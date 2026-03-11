"""
Dhan Market Data Service

Fetches live market data for the landing page using Dhan API.
Provides real-time NIFTY/BANKNIFTY spot prices with automatic token management.
Smart caching: Shows last available data when market is closed.
"""

import os
import json
import requests
from typing import Dict, Any, Optional
from datetime import datetime, timedelta
from pathlib import Path
import pytz
from utils.logging import get_logger
from services.dhan_token_manager import get_token_manager

logger = get_logger(__name__)

class DhanMarketDataService:
    """Service to fetch live market data from Dhan API with auto token refresh"""
    
    def __init__(self):
        # Load credentials from environment
        self.client_id = os.getenv('DHAN_CLIENT_ID')
        self.pin = os.getenv('DHAN_PIN')  # Optional for auto-refresh
        self.totp_secret = os.getenv('DHAN_TOTP_SECRET')  # Optional for auto-refresh
        
        # Manual token (fallback)
        manual_token = os.getenv('DHAN_ACCESS_TOKEN')
        
        # Initialize token manager
        self.token_manager = None
        if self.client_id:
            self.token_manager = get_token_manager(
                client_id=self.client_id,
                pin=self.pin,
                totp_secret=self.totp_secret
            )
            
            # Set manual token if provided
            if manual_token and not (self.pin and self.totp_secret):
                self.token_manager.set_manual_token(manual_token)
        
        # API endpoints
        self.base_url = "https://api.dhan.co/v2"
        self.session = requests.Session()
        
        # Symbol mapping for NSE indices (IDX_I segment)
        self.symbol_map = {
            "NIFTY": {"exchange": "IDX_I", "security_id": "13"},
            "BANKNIFTY": {"exchange": "IDX_I", "security_id": "25"},
            "FINNIFTY": {"exchange": "IDX_I", "security_id": "27"}
        }
    
    def _get_valid_token(self) -> Optional[str]:
        """Get a valid access token (auto-refreshed if needed)"""
        if not self.token_manager:
            logger.error("Token manager not initialized. Set DHAN_CLIENT_ID environment variable.")
            return None
        
        token = self.token_manager.get_valid_token()
        if not token:
            logger.error("No valid token available. Check credentials or set DHAN_ACCESS_TOKEN manually.")
        
        return token
    
    def _get_headers(self) -> Optional[Dict[str, str]]:
        """Get request headers with valid authentication token"""
        token = self._get_valid_token()
        if not token or not self.client_id:
            return None
        
        return {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "access-token": token,
            "client-id": self.client_id
        }
    
    def get_token_status(self) -> Dict[str, Any]:
        """Get current token status and info"""
        if not self.token_manager:
            return {
                'status': 'not_configured',
                'message': 'Dhan credentials not configured'
            }
        
        return self.token_manager.get_token_info()
    
    def get_spot_price(self, symbol: str) -> Optional[float]:
        """
        Get current spot price for NIFTY, BANKNIFTY, or FINNIFTY
        
        Args:
            symbol: NIFTY, BANKNIFTY, or FINNIFTY
            
        Returns:
            Current spot price or None if failed
        """
        try:
            headers = self._get_headers()
            if not headers:
                return None
            
            symbol_info = self.symbol_map.get(symbol.upper())
            if not symbol_info:
                logger.warning(f"Unknown symbol: {symbol}")
                return None
            
            # Get LTP (Last Traded Price)
            ltp_url = f"{self.base_url}/marketfeed/ltp"
            
            payload = {
                symbol_info["exchange"]: [int(symbol_info["security_id"])]
            }
            
            response = self.session.post(ltp_url, json=payload, headers=headers, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                if data.get("status") == "success" and data.get("data"):
                    exchange_data = data["data"].get(symbol_info["exchange"], {})
                    security_data = exchange_data.get(symbol_info["security_id"], {})
                    last_price = security_data.get("last_price")
                    if last_price:
                        return float(last_price)
            elif response.status_code == 401:
                logger.warning("Token expired or invalid, attempting refresh...")
                # Token will auto-refresh on next call
                return None
            
            logger.warning(f"Failed to fetch spot price for {symbol}: {response.status_code}")
            return None
            
        except Exception as e:
            logger.error(f"Error fetching spot price for {symbol}: {e}")
            return None
    
    def get_market_data(self, symbol: str) -> Optional[Dict[str, Any]]:
        """
        Get comprehensive market data including OHLC, volume, etc.
        
        Args:
            symbol: NIFTY, BANKNIFTY, or FINNIFTY
            
        Returns:
            Dictionary with market data or None if failed
        """
        try:
            headers = self._get_headers()
            if not headers:
                return None
            
            symbol_info = self.symbol_map.get(symbol.upper())
            if not symbol_info:
                logger.warning(f"Unknown symbol: {symbol}")
                return None
            
            # Get OHLC data
            ohlc_url = f"{self.base_url}/marketfeed/ohlc"
            
            payload = {
                symbol_info["exchange"]: [int(symbol_info["security_id"])]
            }
            
            response = self.session.post(ohlc_url, json=payload, headers=headers, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                if data.get("status") == "success" and data.get("data"):
                    exchange_data = data["data"].get(symbol_info["exchange"], {})
                    security_data = exchange_data.get(symbol_info["security_id"], {})
                    
                    if security_data:
                        ohlc = security_data.get("ohlc", {})
                        return {
                            'current_price': float(security_data.get('last_price', 0)),
                            'previous_close': float(ohlc.get('close', 0)),
                            'open': float(ohlc.get('open', 0)),
                            'high': float(ohlc.get('high', 0)),
                            'low': float(ohlc.get('low', 0)),
                            'currency': 'INR'
                        }
            elif response.status_code == 401:
                logger.warning("Token expired or invalid, will refresh on next call")
                return None
            
            return None
            
        except Exception as e:
            logger.error(f"Error fetching market data for {symbol}: {e}")
            return None
    
    def _get_cached_data(self, symbol: str) -> Optional[Dict[str, Any]]:
        """Get cached market data for when market is closed"""
        cache_file = Path(f"openalgo/.dhan_cache_{symbol.lower()}.json")
        
        try:
            if cache_file.exists():
                with open(cache_file, 'r') as f:
                    cached = json.load(f)
                    
                # Check if cache is recent (within 24 hours)
                cached_time = datetime.fromisoformat(cached.get('timestamp', ''))
                if datetime.now(pytz.timezone("Asia/Kolkata")) - cached_time < timedelta(hours=24):
                    return cached
        except Exception as e:
            logger.warning(f"Failed to load cached data for {symbol}: {e}")
        
        return None
    
    def _save_to_cache(self, symbol: str, data: Dict[str, Any]):
        """Save market data to cache"""
        cache_file = Path(f"openalgo/.dhan_cache_{symbol.lower()}.json")
        
        try:
            cache_file.parent.mkdir(parents=True, exist_ok=True)
            with open(cache_file, 'w') as f:
                json.dump(data, f, indent=2)
        except Exception as e:
            logger.warning(f"Failed to save cache for {symbol}: {e}")
    
    def calculate_basic_metrics(self, symbol: str) -> Dict[str, Any]:
        """
        Calculate basic market metrics for landing page display
        Smart fallback: Uses live data when available, cached data when market closed
        
        Args:
            symbol: NIFTY, BANKNIFTY, or FINNIFTY
            
        Returns:
            Dictionary with spot price and basic stats
        """
        try:
            market_data = self.get_market_data(symbol)
            
            # Determine actual market status based on IST time (09:15 to 15:30 Mon-Fri)
            ist_now = datetime.now(pytz.timezone("Asia/Kolkata"))
            is_open = ist_now.weekday() < 5 and (
                (ist_now.hour == 9 and ist_now.minute >= 15) or 
                (ist_now.hour > 9 and ist_now.hour < 15) or 
                (ist_now.hour == 15 and ist_now.minute <= 30)
            )
            actual_status = "open" if is_open else "closed"
            
            # If live data available, use it
            if market_data and 'current_price' in market_data:
                current_price = market_data['current_price']
                previous_close = market_data.get('previous_close', current_price)
                
                # Calculate change
                change = current_price - previous_close if previous_close else 0
                change_percent = (change / previous_close * 100) if previous_close else 0
                
                result = {
                    "status": "success",
                    "symbol": symbol,
                    "spot_price": current_price,
                    "change": change,
                    "pChange": change_percent,
                    "open": market_data.get('open'),
                    "high": market_data.get('high'),
                    "low": market_data.get('low'),
                    "previous_close": previous_close,
                    "data_source": "dhan",
                    "market_status": actual_status,
                    "timestamp": ist_now.isoformat()
                }
                
                # Cache for later use
                self._save_to_cache(symbol, result)
                
                return result
            
            # Market closed or API failed - try cached data
            logger.info(f"Live data unavailable for {symbol}, checking cache...")
            cached_data = self._get_cached_data(symbol)
            
            if cached_data:
                # Use previous close as current price when market is closed
                cached_data['market_status'] = 'closed'
                cached_data['data_source'] = 'dhan_cached'
                cached_data['message'] = 'Market closed - showing last available data'
                logger.info(f"Using cached data for {symbol} from {cached_data.get('timestamp')}")
                return cached_data
            
            # No live data and no cache - return error
            return {
                "status": "error",
                "message": "Unable to fetch live data from Dhan API. Please set credentials.",
                "spot_price": None,
                "market_status": "unknown",
                "timestamp": datetime.now(pytz.timezone("Asia/Kolkata")).isoformat()
            }
            
        except Exception as e:
            logger.error(f"Error calculating metrics for {symbol}: {e}")
            
            # Try cache as last resort
            cached_data = self._get_cached_data(symbol)
            if cached_data:
                cached_data['market_status'] = 'closed'
                cached_data['data_source'] = 'dhan_cached'
                return cached_data
            
            return {
                "status": "error",
                "message": str(e),
                "spot_price": None,
                "market_status": "unknown",
                "timestamp": datetime.now(pytz.timezone("Asia/Kolkata")).isoformat()
            }

# Global instance (will auto-load from environment variables)
dhan_service = DhanMarketDataService()
