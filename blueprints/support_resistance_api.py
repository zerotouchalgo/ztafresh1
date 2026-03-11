"""
Support/Resistance API Blueprint

Provides endpoints for calculating support/resistance levels and screening options
"""

from flask import Blueprint, jsonify, request
from utils.logging import get_logger

logger = get_logger(__name__)

sr_bp = Blueprint("support_resistance_api", __name__, url_prefix="/api/v1/sr")


@sr_bp.route("/calculate", methods=["GET"])
def calculate_levels():
    """
    Calculate all support/resistance levels for a symbol
    
    Query Parameters:
        symbol: NIFTY, BANKNIFTY, SENSEX, etc.
    
    Returns:
        JSON with all calculated levels
    """
    try:
        from services.support_resistance_service import support_resistance_service
        from services.rmoney_service import dhan_service
        
        symbol = request.args.get("symbol", "NIFTY")
        
        logger.info(f"Calculating S/R levels for {symbol}")
        
        # Get market data from Dhan
        dhan_data = dhan_service.calculate_basic_metrics(symbol.upper())
        
        if dhan_data.get("status") != "success":
            return jsonify({
                "status": "error",
                "message": "Failed to fetch market data",
                "symbol": symbol
            }), 500
        
        # Prepare market data for calculation
        market_data = {
            'high': dhan_data.get('high', 0),
            'low': dhan_data.get('low', 0),
            'close': dhan_data.get('previous_close', 0),
            'open': dhan_data.get('open', 0),
            'current_price': dhan_data.get('spot_price', 0)
        }
        
        # Calculate all levels
        levels = support_resistance_service.calculate_all_levels(market_data)
        
        return jsonify({
            "status": "success",
            "symbol": symbol,
            "data": levels
        }), 200
        
    except Exception as e:
        logger.exception(f"Error calculating S/R levels: {e}")
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500


@sr_bp.route("/pivots", methods=["GET"])
def get_pivots():
    """
    Get classic pivot points only
    
    Query Parameters:
        symbol: NIFTY, BANKNIFTY, etc.
    
    Returns:
        JSON with pivot points
    """
    try:
        from services.support_resistance_service import support_resistance_service
        from services.rmoney_service import dhan_service
        
        symbol = request.args.get("symbol", "NIFTY")
        
        # Get market data
        dhan_data = dhan_service.calculate_basic_metrics(symbol.upper())
        
        if dhan_data.get("status") != "success":
            return jsonify({
                "status": "error",
                "message": "Failed to fetch market data"
            }), 500
        
        # Calculate pivots
        pivots = support_resistance_service.calculate_classic_pivots(
            high=dhan_data.get('high', 0),
            low=dhan_data.get('low', 0),
            close=dhan_data.get('previous_close', 0)
        )
        
        return jsonify({
            "status": "success",
            "symbol": symbol,
            "pivots": pivots,
            "current_price": dhan_data.get('spot_price', 0)
        }), 200
        
    except Exception as e:
        logger.exception(f"Error calculating pivots: {e}")
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500


@sr_bp.route("/cpr", methods=["GET"])
def get_cpr():
    """
    Get Central Pivot Range (CPR)
    
    Query Parameters:
        symbol: NIFTY, BANKNIFTY, etc.
    
    Returns:
        JSON with CPR levels
    """
    try:
        from services.support_resistance_service import support_resistance_service
        from services.rmoney_service import dhan_service
        
        symbol = request.args.get("symbol", "NIFTY")
        
        # Get market data
        dhan_data = dhan_service.calculate_basic_metrics(symbol.upper())
        
        if dhan_data.get("status") != "success":
            return jsonify({
                "status": "error",
                "message": "Failed to fetch market data"
            }), 500
        
        # Calculate CPR
        cpr = support_resistance_service.calculate_cpr(
            high=dhan_data.get('high', 0),
            low=dhan_data.get('low', 0),
            close=dhan_data.get('previous_close', 0)
        )
        
        return jsonify({
            "status": "success",
            "symbol": symbol,
            "cpr": cpr,
            "current_price": dhan_data.get('spot_price', 0)
        }), 200
        
    except Exception as e:
        logger.exception(f"Error calculating CPR: {e}")
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500


@sr_bp.route("/orb", methods=["GET"])
def get_orb():
    """
    Get Opening Range Breakout (ORB) levels
    
    Query Parameters:
        symbol: NIFTY, BANKNIFTY, etc.
        orb_percent: Breakout percentage (default: 0.5)
    
    Returns:
        JSON with ORB levels
    """
    try:
        from services.support_resistance_service import support_resistance_service
        from services.rmoney_service import dhan_service
        
        symbol = request.args.get("symbol", "NIFTY")
        orb_percent = float(request.args.get("orb_percent", 0.5))
        
        # Get market data
        dhan_data = dhan_service.calculate_basic_metrics(symbol.upper())
        
        if dhan_data.get("status") != "success":
            return jsonify({
                "status": "error",
                "message": "Failed to fetch market data"
            }), 500
        
        # Calculate ORB
        orb = support_resistance_service.calculate_orb_levels(
            open_price=dhan_data.get('open', 0),
            high=dhan_data.get('high', 0),
            low=dhan_data.get('low', 0),
            orb_percent=orb_percent
        )
        
        return jsonify({
            "status": "success",
            "symbol": symbol,
            "orb": orb,
            "current_price": dhan_data.get('spot_price', 0)
        }), 200
        
    except Exception as e:
        logger.exception(f"Error calculating ORB: {e}")
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500


@sr_bp.route("/screen-options", methods=["POST"])
def screen_options():
    """
    Screen options based on multiple criteria
    
    Request Body:
        {
            "symbol": "NIFTY",
            "option_chain": [...],  # Array of option data
            "filters": {
                "min_oi": 10000,
                "min_volume": 1000,
                "max_distance_percent": 5
            }
        }
    
    Returns:
        JSON with screening results
    """
    try:
        from services.option_screener_service import option_screener_service
        from services.rmoney_service import dhan_service
        
        data = request.get_json()
        
        if not data:
            return jsonify({
                "status": "error",
                "message": "No data provided"
            }), 400
        
        symbol = data.get("symbol", "NIFTY")
        option_chain = data.get("option_chain", [])
        filters = data.get("filters", {})
        
        if not option_chain:
            return jsonify({
                "status": "error",
                "message": "Option chain data required"
            }), 400
        
        # Get current price
        dhan_data = dhan_service.calculate_basic_metrics(symbol.upper())
        current_price = dhan_data.get('spot_price', 0)
        
        if current_price == 0:
            return jsonify({
                "status": "error",
                "message": "Failed to fetch current price"
            }), 500
        
        # Screen options
        results = option_screener_service.screen_options(
            option_chain=option_chain,
            current_price=current_price,
            filters=filters
        )
        
        return jsonify({
            "status": "success",
            "symbol": symbol,
            "data": results
        }), 200
        
    except Exception as e:
        logger.exception(f"Error screening options: {e}")
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500


@sr_bp.route("/health", methods=["GET"])
def health_check():
    """Health check endpoint"""
    from flask import jsonify
    logger.info("=== S/R Health check endpoint called ===")
    logger.info(f"Request path: {request.path}")
    logger.info(f"Request method: {request.method}")
    return jsonify({
        "status": "success",
        "service": "Support/Resistance & Option Screener API",
        "version": "1.0.0"
    })
