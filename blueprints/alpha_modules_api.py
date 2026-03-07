"""
Alpha Modules API Blueprint — ZeroTouchAlgo v2.0

Endpoints:
    GET /api/v1/alpha/gap-sentiment     — Overnight Gap Intelligence
    GET /api/v1/alpha/squeeze-monitor   — Gamma Squeeze Monitor
    GET /api/v1/alpha/flow-velocity     — Flow Velocity Breakout Engine
    GET /api/v1/alpha/combined          — Combined alpha ribbon (all 3 + confidence filter)

All endpoints use session or API-key auth consistent with existing intelligence_api.py.
"""

from flask import Blueprint, jsonify, request, session

from database.auth_db import get_api_key, verify_api_key
from services.alpha_intelligence_service import (
    calculate_combined_alpha,
    calculate_gap_intelligence,
    calculate_squeeze_monitor,
    calculate_flow_velocity,
)
from utils.logging import get_logger

logger = get_logger(__name__)

alpha_bp = Blueprint("alpha_modules", __name__, url_prefix="/api/v1/alpha")


def _resolve_auth() -> tuple[str | None, str | None]:
    """
    Resolve user_id and api_key from session or request headers/query.
    Returns (api_key, user_id).
    """
    user_id = session.get("user_id")
    api_key = None

    if user_id:
        api_key = get_api_key(user_id)
    
    if not api_key:
        api_key = request.headers.get("X-API-KEY") or request.args.get("apikey")
        if api_key:
            username = verify_api_key(api_key)
            if not username:
                api_key = None

    # Allow historical/demo fallback for read-only access (consistent with intelligence_api.py)
    if not api_key:
        api_key = "HISTORICAL_FALLBACK"

    return api_key, user_id


def _get_required_params() -> tuple[str | None, str | None, str | None, tuple | None]:
    """Extract and validate underlying/exchange/expiry_date query params."""
    underlying   = request.args.get("underlying", "").strip().upper()
    exchange     = request.args.get("exchange", "").strip().upper()
    expiry_date  = request.args.get("expiry_date", "").strip().upper()

    if not all([underlying, exchange, expiry_date]):
        error = jsonify({
            "status": "error",
            "message": "Missing required parameters: underlying, exchange, expiry_date",
        }), 400
        return None, None, None, error

    return underlying, exchange, expiry_date, None


# ─────────────────────────────────────────────────────────────────────────────
@alpha_bp.route("/gap-sentiment", methods=["GET"])
def gap_sentiment():
    """
    GET /api/v1/alpha/gap-sentiment

    Returns overnight sentiment score (-100 to +100), gap-up/down/flat
    probabilities, and global index contributions.

    Query params: underlying (required but not used for global fetch),
                  exchange, expiry_date
    """
    try:
        # Gap intelligence uses global indices — no auth required for read-only
        result = calculate_gap_intelligence()
        return jsonify(result), 200 if result.get("status") == "success" else 500
    except Exception as e:
        logger.exception(f"Gap sentiment endpoint error: {e}")
        return jsonify({"status": "error", "message": str(e)}), 500


# ─────────────────────────────────────────────────────────────────────────────
@alpha_bp.route("/squeeze-monitor", methods=["GET"])
def squeeze_monitor():
    """
    GET /api/v1/alpha/squeeze-monitor?underlying=NIFTY&exchange=NFO&expiry_date=27MAR25

    Returns squeeze probability (0-100), active flag, danger zone range,
    and GEX z-score.
    """
    try:
        underlying, exchange, expiry_date, err = _get_required_params()
        if err:
            return err

        api_key, _ = _resolve_auth()
        result = calculate_squeeze_monitor(underlying, exchange, expiry_date, api_key)
        status_code = 200 if result.get("status") in ("success", "unavailable") else 500
        return jsonify(result), status_code

    except Exception as e:
        logger.exception(f"Squeeze monitor endpoint error: {e}")
        return jsonify({"status": "error", "message": str(e)}), 500


# ─────────────────────────────────────────────────────────────────────────────
@alpha_bp.route("/flow-velocity", methods=["GET"])
def flow_velocity():
    """
    GET /api/v1/alpha/flow-velocity?underlying=NIFTY&exchange=NFO&expiry_date=27MAR25

    Returns flow state (Neutral/Absorption/Diverging/Breakout Imminent),
    ignition flag, CVD trend, and 30-bar CVD series for mini-chart.
    """
    try:
        underlying, exchange, expiry_date, err = _get_required_params()
        if err:
            return err

        api_key, _ = _resolve_auth()
        result = calculate_flow_velocity(underlying, exchange, expiry_date, api_key)
        status_code = 200 if result.get("status") in ("success", "unavailable") else 500
        return jsonify(result), status_code

    except Exception as e:
        logger.exception(f"Flow velocity endpoint error: {e}")
        return jsonify({"status": "error", "message": str(e)}), 500


# ─────────────────────────────────────────────────────────────────────────────
@alpha_bp.route("/combined", methods=["GET"])
def combined_alpha():
    """
    GET /api/v1/alpha/combined?underlying=NIFTY&exchange=NFO&expiry_date=27MAR25

    Computes all 3 modules in one call and applies the confidence filter.
    Returns the header ribbon data, individual module results, and
    high_confidence_alert flag.

    This is the primary endpoint for the UI ribbon — keep it fast.
    """
    try:
        underlying, exchange, expiry_date, err = _get_required_params()
        if err:
            return err

        api_key, _ = _resolve_auth()

        # Run all three modules
        gap_data     = calculate_gap_intelligence()
        squeeze_data = calculate_squeeze_monitor(underlying, exchange, expiry_date, api_key)
        flow_data    = calculate_flow_velocity(underlying, exchange, expiry_date, api_key)

        # Apply confidence filter
        combined = calculate_combined_alpha(gap_data, squeeze_data, flow_data)

        return jsonify({
            "status":    "success",
            "combined":  combined,
            "gap":       gap_data,
            "squeeze":   squeeze_data,
            "flow":      flow_data,
        }), 200

    except Exception as e:
        logger.exception(f"Combined alpha endpoint error: {e}")
        return jsonify({"status": "error", "message": str(e)}), 500
