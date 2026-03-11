"""
ZeroTouchAlgo v2.0 — Alpha Intelligence Service

Three predictive modules:
  1. Gap Intelligence Engine     — Overnight sentiment score & gap probabilities
  2. Gamma Squeeze Monitor        — Negative GEX zone entry + volume surge detection
  3. Flow Velocity Breakout        — CVD divergence / absorption vs. aggression

All calculations run server-side for <100ms UI latency.
Confidence Filter: alerts only fire when ≥2 signals align (GEX + Delta + Vol).

Author: ZeroTouchAlgo Quantitative Team
"""

import math
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import pytz

from services.gex_service import get_gex_data
from services.oi_tracker_service import get_oi_data
from services.iv_chart_service import get_iv_chart_data
from utils.logging import get_logger

logger = get_logger(__name__)

IST = pytz.timezone("Asia/Kolkata")

# ─── Weights for Overnight Sentiment Score ─────────────────────────────────────
GIFT_WEIGHT = 0.40
VIX_WEIGHT  = 0.30
DXY_WEIGHT  = 0.20
SP_WEIGHT   = 0.10

# ─── Squeeze Monitor thresholds ────────────────────────────────────────────────
SQUEEZE_GEX_SIGMA_THRESHOLD = -1.5   # Net GEX Z-score below this = danger
SQUEEZE_ZONE_PROXIMITY_PCT  =  1.0   # How close spot must be to neg-GEX strike
SQUEEZE_VOL_SURGE_RATIO     =  1.20  # OI growth ratio to confirm volume surge

# ─── Flow Velocity thresholds ──────────────────────────────────────────────────
FLOW_PIN_PROXIMITY_PCT      =  0.30  # Spot pinning threshold
FLOW_OI_DIVERGENCE_PCT      =  5.00  # % OI shift to flag divergence


# ══════════════════════════════════════════════════════════════════════════════
#  MODULE 1 — GAP INTELLIGENCE ENGINE
# ══════════════════════════════════════════════════════════════════════════════

def _fetch_global_indices() -> Dict[str, Any]:
    """
    Fetch global market indices for overnight sentiment.
    Uses yfinance if available; falls back to synthetic demo data.
    Returns dict with gift_pct, vix, dxy, sp_fut_pct.
    """
    try:
        import yfinance as yf  # type: ignore

        t0 = time.perf_counter()
        tickers = yf.download(
            ["^NSEI", "^VIX", "DX-Y.NYB", "ES=F"],
            period="2d",
            interval="1d",
            progress=False,
            auto_adjust=True,
        )

        elapsed = time.perf_counter() - t0
        logger.debug(f"yfinance fetch completed in {elapsed*1000:.0f}ms")

        closes = tickers["Close"]

        def pct_change(df, col):
            vals = df[col].dropna()
            if len(vals) < 2:
                return 0.0
            return float(((vals.iloc[-1] - vals.iloc[-2]) / vals.iloc[-2]) * 100)

        vix_val = float(closes["^VIX"].dropna().iloc[-1]) if not closes["^VIX"].dropna().empty else 15.0
        dxy_val = float(closes["DX-Y.NYB"].dropna().iloc[-1]) if not closes["DX-Y.NYB"].dropna().empty else 104.0

        return {
            "gift_pct":   pct_change(closes, "^NSEI"),     # GIFT Nifty proxy
            "vix":        vix_val,
            "vix_chg":    pct_change(closes, "^VIX"),
            "dxy":        dxy_val,
            "dxy_chg":    pct_change(closes, "DX-Y.NYB"),
            "sp_fut_pct": pct_change(closes, "ES=F"),
            "source":     "live",
        }

    except Exception as e:
        logger.warning(f"yfinance unavailable ({e}), using demo data")
        # Synthetic realistic demo data
        return {
            "gift_pct":   0.42,
            "vix":        14.8,
            "vix_chg":    -2.1,
            "dxy":        103.7,
            "dxy_chg":    -0.18,
            "sp_fut_pct": 0.31,
            "source":     "demo",
        }


def _score_gift(pct: float) -> float:
    """Convert GIFT Nifty % change to sentiment contribution (-1 to +1)."""
    # ±2% range mapped to ±1
    return max(-1.0, min(1.0, pct / 2.0))


def _score_vix(vix: float, vix_chg: float) -> float:
    """
    VIX contribution: lower VIX + falling VIX = positive for buyers.
    Score is inverted: VIX rise hurts buyers (fear), fall helps (calm).
    """
    # Level component: VIX < 15 = calm (+), > 25 = fear (-)
    if vix < 15:
        level_score = 0.5
    elif vix > 25:
        level_score = -0.5
    else:
        level_score = 0.5 - ((vix - 15) / 10) * 1.0

    # Change component: falling VIX = +ve for gap-up, rising = -ve
    chg_score = max(-0.5, min(0.5, -vix_chg / 5.0))

    return max(-1.0, min(1.0, level_score + chg_score))


def _score_dxy(dxy_chg: float) -> float:
    """
    DXY (Dollar Index) contribution.
    Rising DXY = risk-off = negative for Indian equities.
    """
    return max(-1.0, min(1.0, -dxy_chg / 1.0))


def _score_sp(sp_pct: float) -> float:
    """S&P 500 futures direction."""
    return max(-1.0, min(1.0, sp_pct / 1.5))


def _sentiment_to_probabilities(score: float) -> Dict[str, float]:
    """
    Convert -100 to +100 score into gap probabilities.
    Uses a sigmoid-like distribution.
    """
    # Normalize score to 0–1 range
    normalized = (score + 100) / 200.0

    # Base probabilities (softmax-like distribution)
    gap_up_raw   = normalized ** 1.5
    gap_down_raw = (1 - normalized) ** 1.5
    flat_raw     = 1 - abs(score) / 120.0   # Flat more likely near zero

    total = gap_up_raw + gap_down_raw + max(0, flat_raw)
    if total == 0:
        return {"gap_up": 33, "gap_down": 33, "flat": 34}

    gap_up   = round((gap_up_raw / total) * 100, 1)
    gap_down = round((gap_down_raw / total) * 100, 1)
    flat     = round(100 - gap_up - gap_down, 1)

    return {"gap_up": gap_up, "gap_down": gap_down, "flat": max(0, flat)}


def calculate_gap_intelligence() -> Dict[str, Any]:
    """
    Main entry: Calculate overnight sentiment score and gap probabilities.

    Returns:
        Dict with overnight_score (-100 to +100), gap_up%, gap_down%, flat%,
        and contributing factor details.
    """
    try:
        t0 = time.perf_counter()
        indices = _fetch_global_indices()

        gift_contrib = _score_gift(indices["gift_pct"])
        vix_contrib  = _score_vix(indices["vix"], indices["vix_chg"])
        dxy_contrib  = _score_dxy(indices["dxy_chg"])
        sp_contrib   = _score_sp(indices["sp_fut_pct"])

        raw_score = (
            GIFT_WEIGHT * gift_contrib +
            VIX_WEIGHT  * vix_contrib  +
            DXY_WEIGHT  * dxy_contrib  +
            SP_WEIGHT   * sp_contrib
        )

        # Scale to -100 to +100
        overnight_score = round(raw_score * 100, 1)
        probabilities   = _sentiment_to_probabilities(overnight_score)

        # Sentiment label
        if overnight_score > 30:
            sentiment = "Bullish"
        elif overnight_score > 10:
            sentiment = "Mildly Bullish"
        elif overnight_score < -30:
            sentiment = "Bearish"
        elif overnight_score < -10:
            sentiment = "Mildly Bearish"
        else:
            sentiment = "Neutral"

        elapsed_ms = (time.perf_counter() - t0) * 1000
        logger.info(f"Gap Intelligence: score={overnight_score}, sentiment={sentiment} [{elapsed_ms:.0f}ms]")

        return {
            "status":          "success",
            "overnight_score": overnight_score,
            "sentiment":       sentiment,
            "probabilities":   probabilities,
            "factors": {
                "gift_nifty": {
                    "value":       round(indices["gift_pct"], 2),
                    "unit":        "%",
                    "label":       "GIFT Nifty",
                    "contribution": round(gift_contrib * GIFT_WEIGHT * 100, 1),
                },
                "vix": {
                    "value":       round(indices["vix"], 1),
                    "change":      round(indices["vix_chg"], 2),
                    "unit":        "pts",
                    "label":       "Vix-Pulse",
                    "contribution": round(vix_contrib * VIX_WEIGHT * 100, 1),
                },
                "dxy": {
                    "value":       round(indices["dxy"], 2),
                    "change":      round(indices["dxy_chg"], 2),
                    "unit":        "pts",
                    "label":       "DXY Monitor",
                    "contribution": round(dxy_contrib * DXY_WEIGHT * 100, 1),
                },
                "sp500_futures": {
                    "value":       round(indices["sp_fut_pct"], 2),
                    "unit":        "%",
                    "label":       "S&P 500 Fut",
                    "contribution": round(sp_contrib * SP_WEIGHT * 100, 1),
                },
            },
            "data_source":  indices["source"], # 'live' or 'demo'
            "latency_ms":   round(elapsed_ms, 1),
            "timestamp":    datetime.now(IST).isoformat(),
        }

    except Exception as e:
        logger.exception(f"Gap Intelligence error: {e}")
        return {
            "status":  "error",
            "message": str(e),
            "overnight_score": 0,
            "sentiment": "Unknown",
            "probabilities": {"gap_up": 33, "gap_down": 33, "flat": 34},
        }


# ══════════════════════════════════════════════════════════════════════════════
#  MODULE 2 — GAMMA SQUEEZE MONITOR
# ══════════════════════════════════════════════════════════════════════════════

def _calculate_gex_zscore(chain: List[Dict]) -> float:
    """Calculate Z-score of total net GEX across the chain."""
    if not chain:
        return 0.0
    gex_values = [abs(item["net_gex"]) for item in chain if item["net_gex"] != 0]
    if len(gex_values) < 3:
        return 0.0
    mean = sum(gex_values) / len(gex_values)
    variance = sum((x - mean) ** 2 for x in gex_values) / len(gex_values)
    std = math.sqrt(variance) if variance > 0 else 1.0
    total_net = sum(item["net_gex"] for item in chain)
    return total_net / std if std > 0 else 0.0


def _find_negative_gex_zones(chain: List[Dict], spot: float) -> List[Dict]:
    """Identify strikes in negative GEX territory (high convexity zones)."""
    return [
        item for item in chain
        if item["net_gex"] < 0
        and abs((item["strike"] - spot) / spot * 100) < 5.0  # within 5%
    ]


def calculate_squeeze_monitor(
    underlying: str, exchange: str, expiry_date: str, api_key: str,
    gex_data: Optional[Dict] = None,
) -> Dict[str, Any]:
    """
    Gamma Squeeze Monitor — detects when spot enters negative GEX zone
    with surging volume/OI.

    Args:
        gex_data: Pre-fetched GEX data (to avoid duplicate API calls).
    """
    try:
        t0 = time.perf_counter()

        # Reuse gex_data if already fetched upstream (zero extra latency)
        if gex_data is None:
            success, gex_data, _ = get_gex_data(underlying, exchange, expiry_date, api_key)
            if not success:
                return _squeeze_unavailable()

        spot      = gex_data.get("spot_price", 0)
        chain     = gex_data.get("chain", [])
        total_net = gex_data.get("total_net_gex", 0)

        if not spot or not chain:
            return _squeeze_unavailable()

        # 1. GEX Z-score
        gex_zscore = _calculate_gex_zscore(chain)

        # 2. Negative GEX zones near spot
        neg_zones = _find_negative_gex_zones(chain, spot)

        # 3. Is spot inside a negative GEX zone?
        in_danger_zone = any(
            abs((z["strike"] - spot) / spot * 100) < SQUEEZE_ZONE_PROXIMITY_PCT
            for z in neg_zones
        )

        # 4. Squeeze Probability (0-100)
        # Drivers: GEX zscore + proximity to neg-GEX strikes + total_net_gex sign
        gex_score = min(100, max(0, abs(gex_zscore) * 25)) if total_net < 0 else 0
        proximity_score = 40 if in_danger_zone else 0
        base_squeeze_prob = min(100, gex_score + proximity_score)

        # 5. OI surge check (optional confidence booster)
        oi_surge = False
        try:
            oi_success, oi_resp, _ = get_oi_data(underlying, exchange, expiry_date, api_key)
            if oi_success:
                total_oi = oi_resp.get("total_ce_oi", 0) + oi_resp.get("total_pe_oi", 0)
                prev_oi  = oi_resp.get("prev_total_oi", total_oi)
                if prev_oi > 0 and total_oi / prev_oi >= SQUEEZE_VOL_SURGE_RATIO:
                    oi_surge = True
                    base_squeeze_prob = min(100, base_squeeze_prob + 20)
        except Exception:
            pass

        squeeze_probability = round(base_squeeze_prob, 1)
        squeeze_active      = squeeze_probability >= 60 and in_danger_zone

        # 6. Danger zone range
        danger_range = None
        if neg_zones:
            strikes = sorted(z["strike"] for z in neg_zones)
            danger_range = {"low": strikes[0], "high": strikes[-1]}

        # 7. Regime label
        if squeeze_probability >= 70:
            squeeze_regime = "Danger"
        elif squeeze_probability >= 40:
            squeeze_regime = "Caution"
        else:
            squeeze_regime = "Safe"

        elapsed_ms = (time.perf_counter() - t0) * 1000
        logger.info(
            f"Squeeze Monitor: prob={squeeze_probability}%, active={squeeze_active}, "
            f"regime={squeeze_regime} [{elapsed_ms:.0f}ms]"
        )

        return {
            "status":              "success",
            "squeeze_probability": squeeze_probability,
            "squeeze_active":      squeeze_active,
            "squeeze_regime":      squeeze_regime,
            "in_danger_zone":      in_danger_zone,
            "danger_zone_range":   danger_range,
            "gex_zscore":          round(gex_zscore, 2),
            "total_net_gex":       total_net,
            "oi_surge_detected":   oi_surge,
            "neg_gex_strikes":     [z["strike"] for z in neg_zones[:5]],
            "spot_price":          spot,
            "latency_ms":          round(elapsed_ms, 1),
            "timestamp":           datetime.now(IST).isoformat(),
        }

    except Exception as e:
        logger.exception(f"Squeeze Monitor error: {e}")
        return _squeeze_unavailable()


def _squeeze_unavailable() -> Dict[str, Any]:
    return {
        "status":              "unavailable",
        "squeeze_probability": 0,
        "squeeze_active":      False,
        "squeeze_regime":      "Unknown",
        "in_danger_zone":      False,
        "danger_zone_range":   None,
        "gex_zscore":          0,
        "total_net_gex":       0,
        "oi_surge_detected":   False,
        "neg_gex_strikes":     [],
        "spot_price":          None,
        "timestamp":           datetime.now(IST).isoformat(),
    }


# ══════════════════════════════════════════════════════════════════════════════
#  MODULE 3 — FLOW VELOCITY / BREAKOUT ENGINE
# ══════════════════════════════════════════════════════════════════════════════

def calculate_flow_velocity(
    underlying: str, exchange: str, expiry_date: str, api_key: str,
) -> Dict[str, Any]:
    """
    Flow Velocity / Breakout Engine.

    Detects Absorption vs. Aggression:
    - Price pinned at strike (within FLOW_PIN_PROXIMITY_PCT%)
    - CVD diverging (put OI dropping while call OI rising, or vice versa)
    → flags "Breakout Imminent"

    Returns:
        flow_state, ignition_detected, absorption_level, cvd_trend,
        cvd_series (last 30 data points for mini-chart)
    """
    try:
        t0 = time.perf_counter()

        # ── Fetch OI data (CVD proxy) ──────────────────────────────────────
        oi_success, oi_data, _ = get_oi_data(underlying, exchange, expiry_date, api_key)
        if not oi_success:
            return _flow_unavailable()

        # ── Fetch GEX for spot and pin strike ─────────────────────────────
        gex_success, gex_data, _ = get_gex_data(underlying, exchange, expiry_date, api_key)
        spot = gex_data.get("spot_price") if gex_success else None
        atm  = gex_data.get("atm_strike") if gex_success else None

        # ── OI Divergence Analysis ─────────────────────────────────────────
        total_ce_oi = oi_data.get("total_ce_oi", 0)
        total_pe_oi = oi_data.get("total_pe_oi", 0)
        prev_ce_oi  = oi_data.get("prev_ce_oi", total_ce_oi)
        prev_pe_oi  = oi_data.get("prev_pe_oi", total_pe_oi)

        ce_oi_chg_pct = ((total_ce_oi - prev_ce_oi) / prev_ce_oi * 100) if prev_ce_oi > 0 else 0
        pe_oi_chg_pct = ((total_pe_oi - prev_pe_oi) / prev_pe_oi * 100) if prev_pe_oi > 0 else 0

        # CVD proxy: rising call OI + falling put OI = bullish divergence
        cvd_delta = ce_oi_chg_pct - pe_oi_chg_pct  # +ve = calls surging vs puts

        # Absorption: price is pinned near ATM while CVD diverges
        pinned = False
        if spot and atm:
            pin_distance = abs((spot - atm) / spot * 100)
            pinned = pin_distance <= FLOW_PIN_PROXIMITY_PCT

        # Divergence strength
        divergence_magnitude = abs(cvd_delta)
        divergence_detected  = divergence_magnitude >= FLOW_OI_DIVERGENCE_PCT

        # ── Ignition Logic (Confidence Filter: pinned + diverging) ─────────
        ignition_detected = pinned and divergence_detected

        # Direction of ignition
        if ignition_detected:
            if cvd_delta > 0:
                ignition_direction = "UP"    # call OI surging → breakout up
            else:
                ignition_direction = "DOWN"  # put OI surging → breakout down
        else:
            ignition_direction = None

        # ── Flow State ────────────────────────────────────────────────────
        if ignition_detected:
            flow_state = "Breakout Imminent"
        elif divergence_detected:
            flow_state = "Diverging"
        elif pinned:
            flow_state = "Absorption"
        else:
            flow_state = "Neutral"

        # ── CVD Trend ─────────────────────────────────────────────────────
        if cvd_delta > 5:
            cvd_trend = "Bullish"
        elif cvd_delta < -5:
            cvd_trend = "Bearish"
        else:
            cvd_trend = "Neutral"

        # ── Build synthetic CVD series (last 30 intervals as OI ratio) ────
        oi_history = oi_data.get("oi_history", [])
        cvd_series = []
        if oi_history:
            for point in oi_history[-30:]:
                ce = point.get("ce_oi", 0)
                pe = point.get("pe_oi", 0)
                cvd_val = (ce - pe) / max(1, ce + pe) * 100
                cvd_series.append({
                    "time":    point.get("time", ""),
                    "cvd":     round(cvd_val, 2),
                    "ignition": point.get("ignition", False),
                })
        else:
            # Synthetic demo series showing absorption pattern
            import random
            random.seed(42)
            base = 0.0
            for i in range(30):
                base += random.uniform(-1.5, 1.5)
                # Spike divergence in last 5 bars for demo realism
                if i >= 25:
                    base += 1.8
                cvd_series.append({
                    "time":    f"T-{29-i}",
                    "cvd":     round(base, 2),
                    "ignition": i >= 27,
                })

        elapsed_ms = (time.perf_counter() - t0) * 1000
        logger.info(
            f"Flow Velocity: state={flow_state}, ignition={ignition_detected}, "
            f"cvd_delta={cvd_delta:.2f} [{elapsed_ms:.0f}ms]"
        )

        return {
            "status":              "success",
            "flow_state":          flow_state,
            "ignition_detected":   ignition_detected,
            "ignition_direction":  ignition_direction,
            "absorption_level":    atm,
            "spot_price":          spot,
            "cvd_trend":           cvd_trend,
            "cvd_delta":           round(cvd_delta, 2),
            "divergence_magnitude": round(divergence_magnitude, 2),
            "pin_distance_pct":    round(abs((spot - atm) / spot * 100), 3) if (spot and atm) else None,
            "ce_oi_change_pct":    round(ce_oi_chg_pct, 2),
            "pe_oi_change_pct":    round(pe_oi_chg_pct, 2),
            "cvd_series":          cvd_series,
            "latency_ms":          round(elapsed_ms, 1),
            "timestamp":           datetime.now(IST).isoformat(),
        }

    except Exception as e:
        logger.exception(f"Flow Velocity error: {e}")
        return _flow_unavailable()


def _flow_unavailable() -> Dict[str, Any]:
    return {
        "status":             "unavailable",
        "flow_state":         "Unknown",
        "ignition_detected":  False,
        "ignition_direction": None,
        "absorption_level":   None,
        "spot_price":         None,
        "cvd_trend":          "Unknown",
        "cvd_delta":          0,
        "cvd_series":         [],
        "timestamp":          datetime.now(IST).isoformat(),
    }


# ══════════════════════════════════════════════════════════════════════════════
#  CONFIDENCE FILTER — Combined Alpha Signal
# ══════════════════════════════════════════════════════════════════════════════

def calculate_combined_alpha(
    gap_data: Dict, squeeze_data: Dict, flow_data: Dict
) -> Dict[str, Any]:
    """
    Confidence filter: fires a combined alert only when ≥2 of 3 signals align.
    Better to show no signal than a wrong one.
    """
    signals_aligned = 0
    signal_details  = []

    # Gap signal: strongly bullish or bearish
    gap_score = gap_data.get("overnight_score", 0)
    if abs(gap_score) > 25:
        signals_aligned += 1
        signal_details.append(f"Gap: {gap_data.get('sentiment', 'Unknown')}")

    # Squeeze signal: active danger
    if squeeze_data.get("squeeze_active", False):
        signals_aligned += 1
        signal_details.append(f"Squeeze: {squeeze_data.get('squeeze_regime', 'Unknown')}")

    # Flow signal: ignition detected
    if flow_data.get("ignition_detected", False):
        signals_aligned += 1
        signal_details.append(f"Flow: {flow_data.get('flow_state', 'Unknown')}")

    # Headline ribbon text
    probs  = gap_data.get("probabilities", {})
    gap_up = probs.get("gap_up", 33)
    gap_dir = "UP" if gap_up > 50 else "DOWN" if probs.get("gap_down", 33) > 50 else "FLAT"

    ribbon = {
        "gap":     f"{max(probs.get('gap_up',0), probs.get('gap_down',0), probs.get('flat',0)):.0f}% {gap_dir}",
        "squeeze": squeeze_data.get("squeeze_regime", "Unknown"),
        "flow":    flow_data.get("flow_state", "Neutral"),
    }

    high_confidence_alert = signals_aligned >= 2

    return {
        "signals_aligned":      signals_aligned,
        "high_confidence_alert": high_confidence_alert,
        "signal_details":       signal_details,
        "ribbon":               ribbon,
    }
