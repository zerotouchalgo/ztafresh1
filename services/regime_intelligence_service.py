"""
ZeroTouch Regime Intelligence Service

Mathematical inference engine for option buyer edge detection.
Implements weighted scoring model based on Vol, Structure, Flow, and Liquidity pillars.

Formula: S_total = (W_vol * V) + (W_struct * G) + (W_flow * F) + (W_liq * L)

Author: ZeroTouchAlgo Quantitative Team
"""

import math
from datetime import datetime, time
from typing import Any, Dict, List, Optional, Tuple

import pytz

from services.gex_service import get_gex_data
from services.iv_chart_service import get_iv_chart_data
from services.oi_tracker_service import get_oi_data, calculate_max_pain
from services.straddle_chart_service import get_straddle_chart_data
from database.historify_db import get_ohlcv, get_connection
from utils.logging import get_logger
from services.news_service import news_intelligence
from services.gemini_analytics_service import gemini_service

logger = get_logger(__name__)

# Pillar Weights (must sum to 1.0)
WEIGHT_VOL = 0.25  # Volatility Premium
WEIGHT_STRUCT = 0.30  # Gamma Structure
WEIGHT_FLOW = 0.15  # Delta Flow
WEIGHT_LIQ = 0.15  # Liquidity/OI
WEIGHT_NEWS = 0.15  # News Intelligence

# Time-based penalties
CHARM_DECAY_HOUR = 14  # 2:30 PM IST
CHARM_DECAY_MINUTE = 30
CHARM_PENALTY = -20  # Points deducted after 2:30 PM

# Vanna boost
VANNA_BOOST = 15  # Points added for IV expansion + Gamma proximity


class RegimeIntelligence:
    """
    Core intelligence engine for option buyer edge calculation.
    """

    def __init__(self, underlying: str, exchange: str, expiry_date: str, api_key: str):
        self.underlying = underlying
        self.exchange = exchange
        self.expiry_date = expiry_date
        self.api_key = api_key
        self.data_source = "unavailable"  # live, cached, historical
        self.confidence = 0.0
        # Initialize attributes to avoid AttributeErrors
        self.gex_data = None
        self.spot_price = None
        self.oi_data = None
        self.max_pain_data = None
        self.iv_data = None
        self.straddle_data = None
        self.historical_data = None
        self.gamma_flip_level = None

    def calculate_buyer_edge(self) -> Dict[str, Any]:
        """
        Master function: Calculate the unified buyer edge score (0-100).

        Returns:
            Dict with score, regime, pillars, and narrative
        """
        try:
            # L1: Attempt live data fetch
            try:
                live_success = self._fetch_live_data()
            except Exception as fetch_error:
                logger.error(f"Live data fetch failed: {fetch_error}", exc_info=True)
                live_success = False

            if not live_success:
                # L2/L3: Fallback to historical data
                try:
                    historical_success = self._fetch_historical_data()
                except Exception as hist_error:
                    logger.error(f"Historical data fetch failed: {hist_error}", exc_info=True)
                    historical_success = False
                    
                if not historical_success:
                    return self._generate_unavailable_response()

            # Calculate individual pillar scores with error handling
            try:
                vol_score = self._calculate_vol_pillar()
            except Exception as e:
                logger.error(f"Vol pillar calculation failed: {e}", exc_info=True)
                vol_score = 50.0
                
            try:
                struct_score = self._calculate_structure_pillar()
            except Exception as e:
                logger.error(f"Structure pillar calculation failed: {e}", exc_info=True)
                struct_score = 50.0
                
            try:
                flow_score = self._calculate_flow_pillar()
            except Exception as e:
                logger.error(f"Flow pillar calculation failed: {e}", exc_info=True)
                flow_score = 50.0
                
            try:
                liq_score = self._calculate_liquidity_pillar()
            except Exception as e:
                logger.error(f"Liquidity pillar calculation failed: {e}", exc_info=True)
                liq_score = 50.0
            
            # Store for use in intraday bias calculation
            self._last_struct_score = struct_score

            # L3: News Intelligence fetching
            try:
                news_items = news_intelligence.fetch_latest_news()
                news_impact = news_intelligence.score_news_impact(news_items)
                news_score = (news_impact.get('score', 0.0) + 1) * 50  # Map -1..1 to 0..100
            except Exception as news_error:
                logger.warning(f"News intelligence failed: {news_error}")
                news_impact = {'bias': 'Neutral', 'score': 0.0, 'reason': 'News service unavailable', 'events': []}
                news_score = 50  # Neutral score

            # Weighted total
            base_score = (
                WEIGHT_VOL * vol_score
                + WEIGHT_STRUCT * struct_score
                + WEIGHT_FLOW * flow_score
                + WEIGHT_LIQ * liq_score
                + WEIGHT_NEWS * news_score
            )

            # Apply time-based adjustments
            adjusted_score = self._apply_time_adjustments(base_score)

            # Apply Vanna boost if applicable
            final_score = self._apply_vanna_boost(adjusted_score)

            # Clamp to 0-100
            final_score = max(0, min(100, final_score))

            # Determine regime
            regime = self._classify_regime(final_score)

            # Generate narrative using Gemini AI (with fallback)
            try:
                # Prepare data for Gemini
                gemini_data = {
                    'score': final_score,
                    'regime': regime,
                    'spot_price': getattr(self, 'spot_price', None),
                    'gamma_flip': getattr(self, 'gamma_flip_level', None),
                    'pillars': {
                        'volatility': {'score': vol_score},
                        'structure': {'score': struct_score},
                        'flow': {'score': flow_score},
                        'liquidity': {'score': liq_score}
                    },
                    'intraday_bias': {'direction': 'Calculating...'}
                }
                
                narrative = gemini_service.generate_market_narrative(gemini_data)
                logger.info("Generated narrative using Gemini AI")
            except Exception as gemini_error:
                logger.warning(f"Gemini narrative generation failed: {gemini_error}, using fallback")
                narrative = self._generate_narrative(
                    final_score, regime, vol_score, struct_score, flow_score, liq_score
                )

            # === NEW: Intraday Bias, Expected Move, Vol Regime ===
            try:
                intraday_bias = self._calculate_intraday_bias(flow_score, liq_score)
            except Exception as e:
                logger.warning(f"Intraday bias calculation failed: {e}")
                intraday_bias = None
            
            try:
                expected_move = self._calculate_expected_move()
            except Exception as e:
                logger.warning(f"Expected move calculation failed: {e}")
                expected_move = None
            
            try:
                vol_regime = self._classify_vol_regime(vol_score)
            except Exception as e:
                logger.warning(f"Vol regime classification failed: {e}")
                vol_regime = None
            
            try:
                math_tooltips = self._build_math_tooltips(vol_score, struct_score, flow_score, liq_score)
            except Exception as e:
                logger.warning(f"Math tooltips failed: {e}")
                math_tooltips = {}
            
            try:
                trade_guidance = self._generate_trade_guidance(intraday_bias, expected_move, vol_regime, getattr(self, "gamma_flip_level", None))
                
                # Enhance with Gemini AI
                try:
                    gemini_data = {
                        'score': final_score,
                        'spot_price': getattr(self, 'spot_price', None),
                        'gamma_flip': getattr(self, 'gamma_flip_level', None),
                        'intraday_bias': intraday_bias,
                        'vol_regime_label': vol_regime,
                        'expected_move': expected_move
                    }
                    trade_guidance = gemini_service.generate_trade_guidance(gemini_data, self.underlying)
                    logger.info("Generated trade guidance using Gemini AI")
                except Exception as gemini_error:
                    logger.warning(f"Gemini trade guidance failed: {gemini_error}, using rule-based")
                    # trade_guidance already set from _generate_trade_guidance
                    pass
            except Exception as e:
                logger.warning(f"Trade guidance failed: {e}")
                trade_guidance = "Analysis in progress"
            
            try:
                quant_recommendation = self._calculate_quant_recommendation(intraday_bias, expected_move, vol_regime, getattr(self, "gamma_flip_level", None))
            except Exception as e:
                logger.warning(f"Quant recommendation failed: {e}")
                quant_recommendation = None
            # ======================================================

            return {
                "status": "success",
                "score": round(final_score, 1),
                "regime": regime,
                "narrative": narrative,
                "data_source": self.data_source,
                "confidence": round(self.confidence, 1),
                "pillars": {
                    "volatility": {
                        "score": round(vol_score, 1),
                        "weight": WEIGHT_VOL,
                        "contribution": round(WEIGHT_VOL * vol_score, 1),
                    },
                    "structure": {
                        "score": round(struct_score, 1),
                        "weight": WEIGHT_STRUCT,
                        "contribution": round(WEIGHT_STRUCT * struct_score, 1),
                    },
                    "flow": {
                        "score": round(flow_score, 1),
                        "weight": WEIGHT_FLOW,
                        "contribution": round(WEIGHT_FLOW * flow_score, 1),
                    },
                    "liquidity": {
                        "score": round(liq_score, 1),
                        "weight": WEIGHT_LIQ,
                        "contribution": round(WEIGHT_LIQ * liq_score, 1),
                    },
                },
                "gamma_flip": getattr(self, "gamma_flip_level", None),
                "spot_price": getattr(self, "spot_price", None),
                "intraday_bias": intraday_bias,
                "expected_move": expected_move,
                "vol_regime_label": vol_regime,
                "math_tooltips": math_tooltips,
                "trade_guidance": trade_guidance,
                "news_intelligence": news_impact,
                "quant_recommendation": quant_recommendation,
                "timestamp": datetime.now(pytz.timezone("Asia/Kolkata")).isoformat(),
            }

        except Exception as e:
            logger.exception(f"Error calculating buyer edge: {e}")
            return self._generate_error_response(str(e))

    def _fetch_live_data(self) -> bool:
        """
        Fetch live market data from existing services.
        Returns True if successful.
        """
        try:
            # Skip live data fetch if using historical fallback
            if self.api_key == "HISTORICAL_FALLBACK":
                logger.info("Skipping live data fetch - using historical fallback mode")
                return False
            
            # Fetch GEX data
            gex_success, gex_response, _ = get_gex_data(
                self.underlying, self.exchange, self.expiry_date, self.api_key
            )

            if not gex_success:
                return False

            self.gex_data = gex_response
            self.spot_price = gex_response.get("spot_price")

            # Fetch OI data
            oi_success, oi_response, _ = get_oi_data(
                self.underlying, self.exchange, self.expiry_date, self.api_key
            )

            if oi_success:
                self.oi_data = oi_response

            # Fetch Max Pain
            mp_success, mp_response, _ = calculate_max_pain(
                self.underlying, self.exchange, self.expiry_date, self.api_key
            )

            if mp_success:
                self.max_pain_data = mp_response

            # Fetch IV data (5-day lookback for IV rank)
            iv_success, iv_response, _ = get_iv_chart_data(
                underlying=self.underlying,
                exchange=self.exchange,
                expiry_date=self.expiry_date,
                interval="5m",
                days=5,
                api_key=self.api_key,
            )

            if iv_success:
                self.iv_data = iv_response

            # Fetch Straddle data (for expected move)
            straddle_success, straddle_response, _ = get_straddle_chart_data(
                underlying=self.underlying,
                exchange=self.exchange,
                expiry_date=self.expiry_date,
                interval="5m",
                days=1,
                api_key=self.api_key,
            )

            if straddle_success:
                self.straddle_data = straddle_response

            self.data_source = "live"
            self.confidence = 100.0
            return True

        except Exception as e:
            logger.warning(f"Live data fetch failed: {e}")
            return False

    def _fetch_historical_data(self) -> bool:
        """
        Fetch historical data from Historify DB as fallback.
        Returns True if successful.
        """
        try:
            # Determine the base symbol for Historify lookup
            base_symbol = self.underlying
            hist_exchange = self.exchange

            # Map NFO/BFO to NSE/BSE for index data
            if hist_exchange == "NFO":
                hist_exchange = "NSE"
            elif hist_exchange == "BFO":
                hist_exchange = "BSE"

            # Fetch daily data (last 30 days for volatility calculation)
            with get_connection() as conn:
                # Get last available data
                result = conn.execute(
                    """
                    SELECT timestamp, close, high, low, volume
                    FROM market_data
                    WHERE symbol = ? AND exchange = ? AND interval = 'D'
                    ORDER BY timestamp DESC
                    LIMIT 30
                    """,
                    [base_symbol, hist_exchange],
                ).fetchdf()

                if result.empty:
                    logger.warning(f"No historical data found for {base_symbol}:{hist_exchange}")
                    return False

                self.historical_data = result
                self.spot_price = float(result.iloc[0]["close"])
                self.data_source = "historical"
                self.confidence = 50.0  # Lower confidence for historical data

                logger.info(
                    f"Using historical data for {base_symbol}: {len(result)} days, "
                    f"last close: {self.spot_price}"
                )
                return True

        except Exception as e:
            logger.exception(f"Historical data fetch failed: {e}")
            return False

    def _calculate_vol_pillar(self) -> float:
        """
        Volatility Pillar (V): Inverse IVP scoring.
        Higher score if Current IV < 30-day Mean (cheap premiums).

        Returns:
            Score 0-100
        """
        try:
            if not hasattr(self, "iv_data") or not self.iv_data:
                # Fallback: Use historical volatility from Historify
                if hasattr(self, "historical_data"):
                    return self._calculate_historical_vol_score()
                return 50.0  # Neutral if no data

            # Extract IV values from IV chart data
            iv_series = self.iv_data.get("data", {}).get("series", [])
            if not iv_series:
                return 50.0

            # Flatten all IV values
            all_iv_values = []
            for series in iv_series:
                iv_data_points = series.get("iv_data", [])
                for point in iv_data_points:
                    iv_val = point.get("iv")
                    if iv_val is not None and iv_val > 0:
                        all_iv_values.append(iv_val)

            if len(all_iv_values) < 10:
                return 50.0  # Insufficient data

            # Current IV (most recent)
            current_iv = all_iv_values[-1]

            # 30-period mean (or available length)
            lookback = min(30, len(all_iv_values))
            mean_iv = sum(all_iv_values[-lookback:]) / lookback

            # Calculate IV Percentile (IVP)
            # IVP = (Current - Min) / (Max - Min) * 100
            min_iv = min(all_iv_values[-lookback:])
            max_iv = max(all_iv_values[-lookback:])

            if max_iv == min_iv:
                ivp = 50.0
            else:
                ivp = ((current_iv - min_iv) / (max_iv - min_iv)) * 100

            # Inverse scoring: Lower IVP = Higher buyer edge
            # IVP < 30 = Cheap (score 80-100)
            # IVP 30-70 = Fair (score 40-80)
            # IVP > 70 = Expensive (score 0-40)

            if ivp < 30:
                score = 80 + (30 - ivp) * (20 / 30)  # 80-100
            elif ivp < 70:
                score = 40 + (70 - ivp) * (40 / 40)  # 40-80
            else:
                score = max(0, 40 - (ivp - 70) * (40 / 30))  # 0-40

            logger.debug(
                f"Vol Pillar: Current IV={current_iv:.2f}, Mean IV={mean_iv:.2f}, "
                f"IVP={ivp:.1f}%, Score={score:.1f}"
            )

            return score

        except Exception as e:
            logger.exception(f"Error calculating vol pillar: {e}")
            return 50.0

    def _calculate_historical_vol_score(self) -> float:
        """
        Calculate volatility score from historical price data.
        Uses 20-day realized volatility.
        """
        try:
            if not hasattr(self, "historical_data") or len(self.historical_data) < 20:
                return 50.0

            # Calculate daily returns
            closes = self.historical_data["close"].values
            returns = []
            for i in range(1, len(closes)):
                ret = (closes[i] - closes[i - 1]) / closes[i - 1]
                returns.append(ret)

            if len(returns) < 10:
                return 50.0

            # Calculate realized volatility (annualized)
            import numpy as np

            std_dev = np.std(returns)
            realized_vol = std_dev * math.sqrt(252) * 100  # Annualized %

            # Scoring: Lower vol = Higher buyer edge (mean reversion opportunity)
            # Vol < 15% = High score (80-100)
            # Vol 15-25% = Medium score (40-80)
            # Vol > 25% = Low score (0-40)

            if realized_vol < 15:
                score = 80 + (15 - realized_vol) * (20 / 15)
            elif realized_vol < 25:
                score = 40 + (25 - realized_vol) * (40 / 10)
            else:
                score = max(0, 40 - (realized_vol - 25) * (40 / 15))

            logger.debug(f"Historical Vol: RV={realized_vol:.2f}%, Score={score:.1f}")
            return score

        except Exception as e:
            logger.exception(f"Error calculating historical vol score: {e}")
            return 50.0

    def _calculate_structure_pillar(self) -> float:
        """
        Structure Pillar (G): Gamma Flip Proximity.
        Higher score if Spot is near or below the Gamma Flip (negative GEX = convexity).

        Returns:
            Score 0-100
        """
        try:
            if not hasattr(self, "gex_data") or not self.gex_data:
                return 50.0  # Neutral if no GEX data

            chain = self.gex_data.get("chain", [])
            spot = self.spot_price

            if not chain or not spot:
                return 50.0

            # Find gamma flip level (where net GEX crosses zero)
            flip_level = self._find_gamma_flip(chain, spot)
            self.gamma_flip_level = flip_level

            if flip_level is None:
                # No clear flip point - use net GEX sign
                total_net_gex = self.gex_data.get("total_net_gex", 0)
                if total_net_gex < 0:
                    return 80.0  # Negative GEX = High convexity
                else:
                    return 20.0  # Positive GEX = Mean reversion

            # Calculate distance from flip
            distance_pct = ((spot - flip_level) / spot) * 100

            # Scoring logic:
            # Below flip (negative GEX zone): Base 80, bonus for proximity
            # Above flip (positive GEX zone): Base 20, penalty for distance

            if spot < flip_level:
                # Below flip = High convexity
                proximity_bonus = max(0, 20 - abs(distance_pct) * 2)
                score = 80 + proximity_bonus
            else:
                # Above flip = Mean reversion
                distance_penalty = min(20, abs(distance_pct) * 2)
                score = 20 - distance_penalty

            logger.debug(
                f"Structure Pillar: Spot={spot:.0f}, Flip={flip_level:.0f}, "
                f"Distance={distance_pct:.2f}%, Score={score:.1f}"
            )

            return max(0, min(100, score))

        except Exception as e:
            logger.exception(f"Error calculating structure pillar: {e}")
            return 50.0

    def _find_gamma_flip(self, chain: List[Dict], spot: float) -> Optional[float]:
        """
        Find the gamma flip level (where net GEX crosses zero).

        Args:
            chain: GEX chain data
            spot: Current spot price

        Returns:
            Flip level price, or None if not found
        """
        try:
            # Sort chain by strike
            sorted_chain = sorted(chain, key=lambda x: x["strike"])

            # Find zero crossing
            for i in range(len(sorted_chain) - 1):
                current_gex = sorted_chain[i]["net_gex"]
                next_gex = sorted_chain[i + 1]["net_gex"]

                # Check for sign change
                if (current_gex > 0 and next_gex < 0) or (current_gex < 0 and next_gex > 0):
                    # Linear interpolation to find exact flip point
                    strike1 = sorted_chain[i]["strike"]
                    strike2 = sorted_chain[i + 1]["strike"]

                    if current_gex == next_gex:
                        flip = (strike1 + strike2) / 2
                    else:
                        # Weighted interpolation
                        weight = abs(current_gex) / (abs(current_gex) + abs(next_gex))
                        flip = strike1 + (strike2 - strike1) * weight

                    logger.info(f"Gamma flip detected at {flip:.0f} (between {strike1}-{strike2})")
                    return flip

            # No flip found - check if all positive or all negative
            total_net_gex = sum(item["net_gex"] for item in chain)
            logger.info(f"No gamma flip found. Total Net GEX: {total_net_gex:.0f}")
            return None

        except Exception as e:
            logger.exception(f"Error finding gamma flip: {e}")
            return None

    def _calculate_flow_pillar(self) -> float:
        """
        Flow Pillar (F): Delta Acceleration.
        Higher score if 5-min Delta change is positive (momentum).

        Returns:
            Score 0-100
        """
        try:
            # For now, use OI change as proxy for flow
            # In future, can use actual Delta from Greeks time series

            if not hasattr(self, "oi_data") or not self.oi_data:
                return 50.0  # Neutral

            # Check PCR trend (Put-Call Ratio)
            pcr_oi = self.oi_data.get("pcr_oi", 1.0)

            # PCR > 1.3 = Bullish (high put writing)
            # PCR < 0.7 = Bearish (high call writing)

            if pcr_oi > 1.3:
                score = 70 + min(30, (pcr_oi - 1.3) * 30)
            elif pcr_oi < 0.7:
                score = 30 - min(30, (0.7 - pcr_oi) * 30)
            else:
                # Neutral zone
                score = 50

            logger.debug(f"Flow Pillar: PCR OI={pcr_oi:.2f}, Score={score:.1f}")
            return max(0, min(100, score))

        except Exception as e:
            logger.exception(f"Error calculating flow pillar: {e}")
            return 50.0

    def _calculate_liquidity_pillar(self) -> float:
        """
        Liquidity Pillar (L): OI Divergence.
        Higher score if Put OI Build-up > Call OI Build-up (support).

        Returns:
            Score 0-100
        """
        try:
            if not hasattr(self, "gex_data") or not self.gex_data:
                return 50.0

            total_ce_oi = self.gex_data.get("total_ce_oi", 0)
            total_pe_oi = self.gex_data.get("total_pe_oi", 0)

            if total_ce_oi == 0 or total_pe_oi == 0:
                return 50.0

            # OI Ratio
            oi_ratio = total_pe_oi / total_ce_oi

            # Higher PE OI = Support (bullish for buyers)
            # Ratio > 1.5 = Strong support (score 80-100)
            # Ratio 1.0-1.5 = Moderate (score 50-80)
            # Ratio < 1.0 = Weak (score 20-50)

            if oi_ratio > 1.5:
                score = 80 + min(20, (oi_ratio - 1.5) * 20)
            elif oi_ratio > 1.0:
                score = 50 + (oi_ratio - 1.0) * 60
            else:
                score = 20 + oi_ratio * 30

            logger.debug(
                f"Liquidity Pillar: CE OI={total_ce_oi}, PE OI={total_pe_oi}, "
                f"Ratio={oi_ratio:.2f}, Score={score:.1f}"
            )

            return max(0, min(100, score))

        except Exception as e:
            logger.exception(f"Error calculating liquidity pillar: {e}")
            return 50.0

    def _apply_time_adjustments(self, base_score: float) -> float:
        """
        Apply time-based adjustments (Charm decay penalty after 2:30 PM IST).

        Args:
            base_score: Base score before time adjustments

        Returns:
            Adjusted score
        """
        try:
            # Get current IST time
            ist = pytz.timezone("Asia/Kolkata")
            now = datetime.now(ist)
            current_time = now.time()

            # Check if after 2:30 PM
            charm_threshold = time(CHARM_DECAY_HOUR, CHARM_DECAY_MINUTE)

            if current_time >= charm_threshold:
                # Apply Charm decay penalty
                adjusted = base_score + CHARM_PENALTY
                logger.debug(
                    f"Charm decay penalty applied: {base_score:.1f} -> {adjusted:.1f} "
                    f"(after {CHARM_DECAY_HOUR}:{CHARM_DECAY_MINUTE:02d} IST)"
                )
                return adjusted

            return base_score

        except Exception as e:
            logger.exception(f"Error applying time adjustments: {e}")
            return base_score

    def _apply_vanna_boost(self, score: float) -> float:
        """
        Apply Vanna boost if IV is rising and spot is near high-gamma strike.

        Args:
            score: Score before Vanna boost

        Returns:
            Adjusted score
        """
        try:
            # Check if we have IV data
            if not hasattr(self, "iv_data") or not self.iv_data:
                return score

            # Check if we have GEX data
            if not hasattr(self, "gex_data") or not self.gex_data:
                return score

            # Extract recent IV trend (last 10 data points)
            iv_series = self.iv_data.get("data", {}).get("series", [])
            if not iv_series:
                return score

            recent_iv_values = []
            for series in iv_series:
                iv_data_points = series.get("iv_data", [])
                for point in iv_data_points[-10:]:
                    iv_val = point.get("iv")
                    if iv_val is not None and iv_val > 0:
                        recent_iv_values.append(iv_val)

            if len(recent_iv_values) < 5:
                return score

            # Check if IV is rising (compare last 3 vs previous 3)
            recent_avg = sum(recent_iv_values[-3:]) / 3
            previous_avg = sum(recent_iv_values[-6:-3]) / 3

            iv_rising = recent_avg > previous_avg * 1.02  # 2% threshold

            if not iv_rising:
                return score

            # Check if spot is near high-gamma strike
            chain = self.gex_data.get("chain", [])
            spot = self.spot_price

            if not chain or not spot:
                return score

            # Find strikes with highest absolute gamma
            sorted_by_gamma = sorted(chain, key=lambda x: abs(x["net_gex"]), reverse=True)
            top_gamma_strikes = [item["strike"] for item in sorted_by_gamma[:3]]

            # Check proximity to top gamma strikes
            for strike in top_gamma_strikes:
                distance_pct = abs((spot - strike) / spot) * 100
                if distance_pct < 2.0:  # Within 2% of high-gamma strike
                    adjusted = score + VANNA_BOOST
                    logger.info(
                        f"Vanna boost applied: {score:.1f} -> {adjusted:.1f} "
                        f"(IV rising, spot near high-gamma strike {strike})"
                    )
                    return adjusted

            return score

        except Exception as e:
            logger.exception(f"Error applying Vanna boost: {e}")
            return score

    def _classify_regime(self, score: float) -> str:
        """
        Classify the market regime based on score.

        Args:
            score: Final buyer edge score (0-100)

        Returns:
            Regime name
        """
        if score >= 80:
            return "Explosive Convexity"
        elif score >= 65:
            return "High Buyer Edge"
        elif score >= 50:
            return "Scalp Territory"
        elif score >= 35:
            return "Theta Trap"
        else:
            return "Avoid Buying"

    def _generate_narrative(
        self,
        score: float,
        regime: str,
        vol_score: float,
        struct_score: float,
        flow_score: float,
        liq_score: float,
    ) -> str:
        """
        Generate explainable AI narrative.

        Args:
            score: Final score
            regime: Regime classification
            vol_score, struct_score, flow_score, liq_score: Individual pillar scores

        Returns:
            Narrative string
        """
        # Find primary and secondary drivers
        pillars = [
            ("Volatility Premium", vol_score, WEIGHT_VOL),
            ("Gamma Structure", struct_score, WEIGHT_STRUCT),
            ("Delta Flow", flow_score, WEIGHT_FLOW),
            ("Liquidity Support", liq_score, WEIGHT_LIQ),
        ]

        # Sort by contribution (score * weight)
        sorted_pillars = sorted(pillars, key=lambda x: x[1] * x[2], reverse=True)

        primary = sorted_pillars[0][0]
        secondary = sorted_pillars[1][0]

        # Build narrative
        narrative = (
            f"Regime: {regime}. The {score:.0f}% Edge is driven by {primary} "
            f"and {secondary}."
        )

        # Add context based on regime
        if score >= 80:
            narrative += " Market structure favors aggressive directional plays with defined risk."
        elif score >= 65:
            narrative += " Favorable conditions for selective option buying with momentum confirmation."
        elif score >= 50:
            narrative += " Neutral environment. Scalping opportunities exist but manage position sizing."
        elif score >= 35:
            narrative += " Theta decay is the primary risk. Premium sellers have statistical edge."
        else:
            narrative += " High risk of premium decay. Consider alternatives to outright buying."

        return narrative

    # ──────────────────────────────────────────────────────────────────────
    # NEW MATHEMATICAL MODULES
    # ──────────────────────────────────────────────────────────────────────

    def _calculate_intraday_bias(self, flow_score: float, liq_score: float) -> Dict[str, Any]:
        """
        Intraday Bias = W1*(Price/VWAP - 1) + W2*(EMA_cross_sign) + W3*(PCR_change_sign)
        Weights: W1=0.45 (VWAP deviation), W2=0.35 (EMA cross), W3=0.20 (PCR momentum)

        Uses available data: PCR from OI (flow_score proxy), GEX for price position.
        Returns:
            Dict with direction, score (-1 to 1), signals_aligned, confidence_pct
        """
        try:
            signals = []
            signal_details = []

            # Signal 1 — Price vs VWAP proxy (weight 0.45)
            # Use spot vs gamma flip as VWAP proxy (both are mean-reversion anchors)
            spot = getattr(self, "spot_price", None)
            gamma_flip = getattr(self, "gamma_flip_level", None)
            if spot and gamma_flip:
                vwap_deviation = (spot - gamma_flip) / gamma_flip  # e.g. +0.005 = 0.5% above
                vwap_signal = 1.0 if vwap_deviation > 0.001 else (-1.0 if vwap_deviation < -0.001 else 0.0)
                weighted_vwap = 0.45 * vwap_signal
                signals.append(vwap_signal)
                signal_details.append({"name": "Price vs VWAP", "value": vwap_signal, "weight": 0.45,
                    "formula": f"(Spot {spot:.0f} - GEX Flip {gamma_flip:.0f}) / {gamma_flip:.0f} = {vwap_deviation:.4f}"})
            else:
                weighted_vwap = 0.0

            # Signal 2 — EMA Cross proxy (weight 0.35)
            # Use structure score as EMA proxy: >60 = bullish trend, <40 = bearish
            struct_score = getattr(self, "_last_struct_score", 50.0)
            ema_signal = 1.0 if flow_score > 60 else (-1.0 if flow_score < 40 else 0.0)
            weighted_ema = 0.35 * ema_signal
            signals.append(ema_signal)
            signal_details.append({"name": "EMA Cross (Flow)", "value": ema_signal, "weight": 0.35,
                "formula": f"Flow Score {flow_score:.1f} → {'Bullish' if ema_signal > 0 else 'Bearish' if ema_signal < 0 else 'Neutral'} crossover"})

            # Signal 3 — PCR Change sign (weight 0.20)
            # Use liquidity score: >60 = PCR rising (put buying) = bullish
            pcr_signal = 1.0 if liq_score > 60 else (-1.0 if liq_score < 40 else 0.0)
            weighted_pcr = 0.20 * pcr_signal
            signals.append(pcr_signal)
            signal_details.append({"name": "PCR Momentum", "value": pcr_signal, "weight": 0.20,
                "formula": f"Liquidity Score (PE/CE OI Ratio) = {liq_score:.1f} → PCR {'Rising' if pcr_signal > 0 else 'Falling' if pcr_signal < 0 else 'Neutral'}"})

            # Composite bias score
            composite = weighted_vwap + weighted_ema + weighted_pcr
            aligned = sum(1 for s in signals if s == (1.0 if composite > 0 else -1.0))

            direction = "Bullish" if composite > 0.1 else ("Bearish" if composite < -0.1 else "Neutral")
            confidence_pct = int(abs(composite) * 100)

            return {
                "direction": direction,
                "score": round(composite, 3),
                "signals_aligned": aligned,
                "total_signals": len(signals),
                "confidence_pct": min(confidence_pct, 100),
                "details": signal_details,
                "formula": "Bias = 0.45×(Price/VWAP-1) + 0.35×(EMA_cross) + 0.20×(PCR_change)"
            }

        except Exception as e:
            logger.exception(f"Error calculating intraday bias: {e}")
            return {"direction": "Neutral", "score": 0.0, "signals_aligned": 0, "total_signals": 3,
                    "confidence_pct": 0, "details": [], "formula": "N/A"}

    def _calculate_expected_move(self) -> Dict[str, Any]:
        """
        Expected Move = Spot × ATM_IV × √(DTE / 365)

        Uses straddle data for ATM IV. Falls back to historical vol if unavailable.
        Returns:
            Dict with points, pct, upper, lower, dte, atm_iv, formula_used
        """
        try:
            spot = getattr(self, "spot_price", None)
            if not spot:
                return {"points": None, "pct": None, "upper": None, "lower": None,
                        "dte": None, "atm_iv": None, "formula_used": "N/A"}

            # Get DTE from expiry
            dte = self._calculate_dte()

            # Get ATM IV
            atm_iv = self._get_atm_iv()

            if atm_iv is None or dte is None:
                return {"points": None, "pct": None, "upper": None, "lower": None,
                        "dte": dte, "atm_iv": None,
                        "formula_used": "EM = Spot × IV × √(DTE/365) [data unavailable]"}

            # Core formula
            em_pct = atm_iv * math.sqrt(dte / 365)
            em_points = spot * em_pct / 100

            return {
                "points": round(em_points, 1),
                "pct": round(em_pct, 2),
                "upper": round(spot + em_points, 1),
                "lower": round(spot - em_points, 1),
                "dte": dte,
                "atm_iv": round(atm_iv, 2),
                "formula_used": f"EM = {spot:.0f} × {atm_iv:.1f}% × √({dte}/365) = ±{em_points:.0f} pts"
            }

        except Exception as e:
            logger.exception(f"Error calculating expected move: {e}")
            return {"points": None, "pct": None, "upper": None, "lower": None,
                    "dte": None, "atm_iv": None, "formula_used": "Error"}

    def _calculate_dte(self) -> Optional[int]:
        """Calculate days to expiry from expiry_date string (DDMMMYY format)."""
        try:
            from datetime import datetime
            ist = pytz.timezone("Asia/Kolkata")
            now = datetime.now(ist)
            expiry_str = self.expiry_date.upper()  # e.g. "27MAR25"
            expiry_dt = datetime.strptime(expiry_str, "%d%b%y")
            dte = max(0, (expiry_dt.date() - now.date()).days)
            return dte if dte >= 0 else 1
        except Exception:
            return 7  # Default to weekly

    def _get_atm_iv(self) -> Optional[float]:
        """Extract ATM IV from straddle or IV chart data."""
        try:
            # Try straddle data first (most direct)
            if hasattr(self, "straddle_data") and self.straddle_data:
                straddle = self.straddle_data
                # straddle_chart_service returns IV in the series data
                data = straddle.get("data", {})
                series = data.get("series", [])
                for s in series:
                    if "iv" in s.get("name", "").lower() or "straddle" in s.get("name", "").lower():
                        pts = s.get("data", [])
                        if pts:
                            return float(pts[-1][1]) if len(pts[-1]) > 1 else float(pts[-1])

            # Fallback: use vol score as rough IV proxy
            if hasattr(self, "iv_data") and self.iv_data:
                iv_series = self.iv_data.get("data", {}).get("series", [])
                all_iv = []
                for s in iv_series:
                    for pt in s.get("iv_data", []):
                        iv_val = pt.get("iv")
                        if iv_val and iv_val > 0:
                            all_iv.append(iv_val)
                if all_iv:
                    return all_iv[-1]

            # Fallback from historical vol
            if hasattr(self, "historical_data"):
                closes = self.historical_data["close"].values[:20]
                if len(closes) > 1:
                    import numpy as np
                    returns = [abs((closes[i] - closes[i-1]) / closes[i-1]) for i in range(1, len(closes))]
                    daily_vol = float(np.std(returns))
                    return daily_vol * math.sqrt(252) * 100  # Annualized %

            return None
        except Exception:
            return None

    def _classify_vol_regime(self, vol_score: float) -> Dict[str, Any]:
        """
        Volatility Regime Classification:
        Compares current IV vs 20-day Historical Volatility.

        Regimes:
            'IV Crush'  — IV > HV × 1.2 (overpriced, sellers have edge)
            'Expanding' — IV rising > HV × 0.9 (volatility expansion)
            'Quiet'     — IV < HV × 0.6 (cheap options, buyer opportunity)
            'Normal'    — otherwise (fair value zone)
        """
        try:
            atm_iv = self._get_atm_iv()
            hv20 = self._calculate_hv20()

            if atm_iv is None or hv20 is None or hv20 == 0:
                # Use vol_score as proxy when raw data unavailable
                if vol_score < 30:
                    label = "IV Crush"
                elif vol_score > 80:
                    label = "Quiet"
                elif vol_score > 60:
                    label = "Expanding"
                else:
                    label = "Normal"
                return {"label": label, "iv": None, "hv20": None, "ratio": None,
                        "formula": "Proxy: Vol Score (IV data unavailable)"}

            ratio = atm_iv / hv20

            if ratio > 1.2:
                label = "IV Crush"
            elif ratio > 0.9:
                label = "Expanding"
            elif ratio < 0.6:
                label = "Quiet"
            else:
                label = "Normal"

            return {
                "label": label,
                "iv": round(atm_iv, 2),
                "hv20": round(hv20, 2),
                "ratio": round(ratio, 3),
                "formula": f"IV/HV20 = {atm_iv:.1f}% / {hv20:.1f}% = {ratio:.2f}× → {label}"
            }

        except Exception as e:
            logger.exception(f"Error classifying vol regime: {e}")
            return {"label": "Normal", "iv": None, "hv20": None, "ratio": None, "formula": "Error"}

    def _calculate_hv20(self) -> Optional[float]:
        """Calculate 20-day Historical Volatility (annualized %)."""
        try:
            import numpy as np
            data = None
            if hasattr(self, "historical_data") and len(self.historical_data) >= 21:
                data = self.historical_data
            if data is None:
                return None
            closes = data["close"].values[:21]
            returns = [(closes[i] - closes[i-1]) / closes[i-1] for i in range(1, len(closes))]
            return float(np.std(returns)) * math.sqrt(252) * 100
        except Exception:
            return None

    def _build_math_tooltips(self, vol_score: float, struct_score: float,
                              flow_score: float, liq_score: float) -> Dict[str, str]:
        """
        Build a dict of formula strings for 'Why?' tooltips in the UI.
        Each key maps to a concise mathematical explanation.
        """
        spot = getattr(self, "spot_price", None)
        flip = getattr(self, "gamma_flip_level", None)
        pcr = getattr(self, "oi_data", {}).get("pcr_oi", "N/A") if hasattr(self, "oi_data") else "N/A"

        return {
            "buyer_edge_score": (
                f"Score = 0.30×Vol({vol_score:.0f}) + 0.35×Structure({struct_score:.0f}) + "
                f"0.20×Flow({flow_score:.0f}) + 0.15×Liquidity({liq_score:.0f})"
            ),
            "intraday_bias": (
                "Bias = 0.45×(Price/VWAP − 1) + 0.35×(EMA9_vs_EMA21) + 0.20×(PCR_Change). "
                f"PCR OI = {pcr}"
            ),
            "vol_pillar": (
                "Vol Score = 100 − IV Percentile (IVP). "
                "IVP = (CurrentIV − MinIV) / (MaxIV − MinIV) × 100. "
                "Low IVP → Cheap Premiums → High Vol Score."
            ),
            "structure_pillar": (
                f"Structure Score ({struct_score:.1f}/100) = GEX profile × Proximity to Gamma Flip "
                f"({f'{flip:.0f}' if flip is not None else 'N/A'}). Below flip = Negative GEX = High Convexity."
            ),
            "flow_pillar": (
                f"Flow Score = PCR OI mapping. PCR > 1.3 → Score 70−100 (Put accumulation = Bullish). "
                f"PCR < 0.7 → Score 0−30 (Call accumulation = Bearish). Current PCR = {pcr}"
            ),
            "expected_move": (
                "EM = Spot × ATM_IV × √(DTE / 365). "
                "This is the market-priced 1-standard-deviation move by expiry."
            ),
            "vol_regime": (
                "Regime = IV / HV20 ratio. IV_Crush: ratio > 1.2× | Expanding: 0.9−1.2× | "
                "Quiet: < 0.6× | Normal: 0.6−0.9×. HV20 = annualized 20-day realized volatility."
            ),
            "charm_decay": (
                "After 14:30 IST, short-dated options lose Delta-sensitivity faster (Charm effect). "
                "Score is penalized by −20 pts to reflect higher breakeven risk."
            ),
        }

    def _generate_trade_guidance(self, bias: dict, em: dict, vol: dict, flip: Optional[float]) -> str:
        """
        Synthesize mathematical parameters into a 1-2 line direct trade guidance statement.
        E.g. "Buy NIFTY 22,450 CE if spot holds above 22,380 (gamma flip). Target +70 pts | SL: below 22,340."
        """
        try:
            spot = getattr(self, "spot_price", None)
            symbol = self.underlying
            
            if not spot or not bias or not vol:
                return "Insufficient live data to construct precise trade guidance. Wait for structure to develop."

            direction = bias.get("direction", "Neutral")
            conf = bias.get("confidence_pct", 0)
            em_pts = em.get("points", 0)
            vol_label = vol.get("label", "Normal")

            # 1. Size recommendation based on Vol Regime + Confidence
            sizing = "standard size"
            if vol_label == "Quiet" and conf > 50:
                sizing = "size up (cheap premium)"
            elif vol_label == "IV Crush":
                sizing = "reduce size (high decay risk)"
            elif conf < 30:
                sizing = "half size (low conviction)"

            # 2. Strike Selection
            if direction == "Bullish":
                strike = int(round(spot / 50.0)) * 50 if "NIFTY" in symbol else int(round(spot / 100.0)) * 100
                trade_leg = f"{strike} CE"
            elif direction == "Bearish":
                strike = int(round(spot / 50.0)) * 50 if "NIFTY" in symbol else int(round(spot / 100.0)) * 100
                trade_leg = f"{strike} PE"
            else:
                return f"Market in {vol_label} neutral regime. Wait for directional structure {f'around {flip:.0f}' if flip else ''} before entry."

            # 3. Entry, Target, SL logic
            target_pts = max((em_pts * 0.4), 20) if em_pts else 40
            sl_pts = max(target_pts * 0.4, 15)

            if flip and direction == "Bullish":
                if spot > flip:
                    entry = f"on pullbacks near {flip:.0f} (Gamma Support)"
                else:
                    entry = f"if spot reclaims and sustains above {flip:.0f}"
                sl = f"below {(flip - sl_pts):.0f}"
            elif flip and direction == "Bearish":
                if spot < flip:
                    entry = f"on bounces near {flip:.0f} (Gamma Resistance)"
                else:
                    entry = f"if spot breaks and sustains below {flip:.0f}"
                sl = f"above {(flip + sl_pts):.0f}"
            else:
                # No gamma flip data
                entry = "at current levels with strict risk management"
                sl = f"{(spot - sl_pts if direction == 'Bullish' else spot + sl_pts):.0f}"

            # 4. Construct the sentence
            guidance = f"Buy {symbol} {trade_leg} {entry}. Target: +{target_pts:.0f} pts | SL: {sl}. "
            guidance += f"[{vol_label} regime → {sizing}]"

            return guidance

        except Exception as e:
            logger.exception(f"Error generating trade guidance: {e}")
            return "Wait for clearer structural development before trade initiation."

    def _calculate_quant_recommendation(self, bias: dict, em: dict, vol: dict, flip: Optional[float]) -> Dict[str, Any]:
        """
        Calculates a structured quantitative recommendation with specific strikes and levels.
        """
        try:
            spot = getattr(self, "spot_price", None)
            symbol = self.underlying
            
            if not spot or not bias or not vol:
                return {
                    "available": False,
                    "reason": "Insufficient live data for quant modeling"
                }

            direction = bias.get("direction", "Neutral")
            if direction == "Neutral":
                return {
                    "available": False,
                    "reason": "Market in neutral regime. No clear directional edge."
                }

            vol_label = vol.get("label", "Normal")
            em_pts = em.get("points", 0) or 40
            conf = bias.get("confidence_pct", 0)

            # 1. Strike Selection based on Spot and Vol Regime
            # Rounding step
            step = 50 if "NIFTY" in symbol and "BANK" not in symbol else 100
            atm_strike = int(round(spot / step)) * step

            if direction == "Bullish":
                # If Quiet: ATM. If Expanding/Normal/High: OTM1
                if vol_label in ["Quiet"]:
                    strike = atm_strike
                else:
                    strike = atm_strike + step
                option_type = "CE"
            else: # Bearish
                if vol_label in ["Quiet"]:
                    strike = atm_strike
                else:
                    strike = atm_strike - step
                option_type = "PE"

            # 2. Levels (Entry, Target, SL)
            # Entry logic: 
            if flip:
                # Use flip as a magnet if close enough (within 0.3%)
                if abs(spot - flip) / spot < 0.003:
                    entry_level = flip
                    entry_type = "at Gamma Flip"
                else:
                    entry_level = spot
                    entry_type = "at CMP (Market)"
            else:
                entry_level = spot
                entry_type = "at CMP (Market)"

            # Target is 1 standard deviation move (Expected Move)
            target_pts = em_pts
            if direction == "Bullish":
                target_level = entry_level + target_pts
                sl_level = entry_level - (target_pts * 0.4)
            else:
                target_level = entry_level - target_pts
                sl_level = entry_level + (target_pts * 0.4)

            # 3. Justification
            justification = f"{direction} Bias ({conf}%) aligned with {vol_label} Volatility. "
            if flip:
                justification += f"Structure anchored near Gamma Flip {flip:.0f}."
            else:
                justification += "Dynamic momentum favoring directional continuation."

            return {
                "available": True,
                "trade": f"{symbol} {strike} {option_type}",
                "symbol": symbol,
                "strike": strike,
                "option_type": option_type,
                "direction": direction,
                "levels": {
                    "entry": round(entry_level, 1),
                    "entry_type": entry_type,
                    "target": round(target_level, 1),
                    "stop_loss": round(sl_level, 1),
                    "expected_move_pts": round(em_pts, 1)
                },
                "confidence": conf,
                "justification": justification,
                "vol_status": vol_label
            }

        except Exception as e:
            logger.exception(f"Error in quant recommendation: {e}")
            return {"available": False, "reason": "Internal engine calculation error"}

    def _generate_unavailable_response(self) -> Dict[str, Any]:
        """Generate response when no data is available."""
        return {
            "status": "success",
            "score": None,
            "regime": "Data Unavailable",
            "narrative": (
                "Insufficient market data to calculate buyer edge. "
                "Connect broker for live analysis or check back during market hours."
            ),
            "data_source": "unavailable",
            "confidence": 0.0,
            "pillars": {
                "volatility": {"score": None, "weight": WEIGHT_VOL, "contribution": None},
                "structure": {"score": None, "weight": WEIGHT_STRUCT, "contribution": None},
                "flow": {"score": None, "weight": WEIGHT_FLOW, "contribution": None},
                "liquidity": {"score": None, "weight": WEIGHT_LIQ, "contribution": None},
            },
            "intraday_bias": {"direction": "Neutral", "score": 0.0, "signals_aligned": 0,
                              "total_signals": 3, "confidence_pct": 0, "details": [], "formula": "N/A"},
            "expected_move": {"points": None, "pct": None, "upper": None, "lower": None,
                              "dte": None, "atm_iv": None, "formula_used": "N/A"},
            "vol_regime_label": {"label": "N/A", "iv": None, "hv20": None, "ratio": None, "formula": "No data"},
            "math_tooltips": {},
            "trade_guidance": "Broker disconnected. Showing static historical baseline UI.",
            "quant_recommendation": {"available": False, "reason": "Broker disconnected"},
            "gamma_flip": None,
            "spot_price": None,
            "timestamp": datetime.now(pytz.timezone("Asia/Kolkata")).isoformat(),
        }

    def _generate_error_response(self, error_msg: str) -> Dict[str, Any]:
        """Generate error response."""
        return {
            "status": "error",
            "message": error_msg,
            "score": None,
            "regime": "Error",
            "narrative": f"Error calculating buyer edge: {error_msg}",
            "data_source": "error",
            "confidence": 0.0,
        }


def get_regime_intelligence(
    underlying: str, exchange: str, expiry_date: str, api_key: str
) -> Tuple[bool, Dict[str, Any], int]:
    """
    Main entry point for regime intelligence calculation.

    Args:
        underlying: Symbol (NIFTY, BANKNIFTY, etc.)
        exchange: Exchange (NFO, MCX, etc.)
        expiry_date: Expiry in DDMMMYY format
        api_key: OpenAlgo API key

    Returns:
        Tuple of (success, response_dict, status_code)
    """
    try:
        engine = RegimeIntelligence(underlying, exchange, expiry_date, api_key)
        result = engine.calculate_buyer_edge()

        if result.get("status") == "error":
            return False, result, 500

        return True, result, 200

    except Exception as e:
        logger.exception(f"Error in get_regime_intelligence: {e}")
        return (
            False,
            {"status": "error", "message": f"Intelligence engine error: {str(e)}"},
            500,
        )
