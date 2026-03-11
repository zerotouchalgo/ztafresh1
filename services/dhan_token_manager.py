"""
Dhan Token Manager

Automatically manages Dhan API token lifecycle:
- Generates tokens using PIN/TOTP
- Stores tokens securely
- Auto-refreshes before expiration
- Falls back to manual token if auto-generation fails
"""

import os
import json
import time
from datetime import datetime, timedelta
from typing import Optional, Dict, Any
from pathlib import Path
import jwt
from utils.logging import get_logger

logger = get_logger(__name__)

class DhanTokenManager:
    """Manages Dhan API token lifecycle with automatic refresh"""
    
    def __init__(self, client_id: str, pin: Optional[str] = None, totp_secret: Optional[str] = None):
        """
        Initialize token manager
        
        Args:
            client_id: Dhan client ID
            pin: Dhan login PIN (optional, for auto-generation)
            totp_secret: TOTP secret key (optional, for auto-generation)
        """
        self.client_id = client_id
        self.pin = pin
        self.totp_secret = totp_secret
        
        # Token storage
        self.token_file = Path("openalgo/.dhan_token_cache.json")
        self.current_token = None
        self.token_expiry = None
        
        # Load cached token if available
        self._load_cached_token()
    
    def _load_cached_token(self):
        """Load token from cache file"""
        try:
            if self.token_file.exists():
                with open(self.token_file, 'r') as f:
                    data = json.load(f)
                    
                self.current_token = data.get('access_token')
                expiry_str = data.get('expiry')
                
                if expiry_str:
                    self.token_expiry = datetime.fromisoformat(expiry_str)
                    
                    # Check if token is still valid
                    if self.token_expiry > datetime.now():
                        logger.info(f"Loaded cached token, expires at {self.token_expiry}")
                        return
                    else:
                        logger.info("Cached token expired, will generate new one")
                        
        except Exception as e:
            logger.warning(f"Failed to load cached token: {e}")
    
    def _save_token_to_cache(self, token: str, expiry: datetime):
        """Save token to cache file"""
        try:
            # Create directory if it doesn't exist
            self.token_file.parent.mkdir(parents=True, exist_ok=True)
            
            data = {
                'access_token': token,
                'expiry': expiry.isoformat(),
                'client_id': self.client_id,
                'generated_at': datetime.now().isoformat()
            }
            
            with open(self.token_file, 'w') as f:
                json.dump(data, f, indent=2)
                
            logger.info(f"Token cached, expires at {expiry}")
            
        except Exception as e:
            logger.error(f"Failed to save token to cache: {e}")
    
    def _decode_token_expiry(self, token: str) -> Optional[datetime]:
        """Extract expiry time from JWT token"""
        try:
            # Decode without verification (we just need the expiry)
            decoded = jwt.decode(token, options={"verify_signature": False})
            exp_timestamp = decoded.get('exp')
            
            if exp_timestamp:
                return datetime.fromtimestamp(exp_timestamp)
                
        except Exception as e:
            logger.warning(f"Failed to decode token expiry: {e}")
            
        return None
    
    def _generate_totp(self) -> Optional[str]:
        """Generate TOTP code from secret"""
        if not self.totp_secret:
            return None
            
        try:
            import pyotp
            totp = pyotp.TOTP(self.totp_secret)
            return totp.now()
        except ImportError:
            logger.error("pyotp not installed. Install with: pip install pyotp")
            return None
        except Exception as e:
            logger.error(f"Failed to generate TOTP: {e}")
            return None
    
    def _generate_new_token(self) -> Optional[str]:
        """Generate new token using PIN and TOTP"""
        if not self.pin or not self.totp_secret:
            logger.warning("PIN or TOTP secret not configured, cannot auto-generate token")
            return None
            
        try:
            from dhanhq import DhanLogin
            
            # Generate TOTP
            totp_code = self._generate_totp()
            if not totp_code:
                logger.error("Failed to generate TOTP code")
                return None
            
            logger.info("Generating new Dhan access token...")
            
            # Initialize DhanLogin
            dhan_login = DhanLogin(self.client_id)
            
            # Generate token
            token_data = dhan_login.generate_token(self.pin, totp_code)
            
            if token_data and 'access_token' in token_data:
                access_token = token_data['access_token']
                
                # Decode expiry from token
                expiry = self._decode_token_expiry(access_token)
                if not expiry:
                    # Default to 24 hours if we can't decode
                    expiry = datetime.now() + timedelta(hours=24)
                
                # Save to cache
                self._save_token_to_cache(access_token, expiry)
                
                self.current_token = access_token
                self.token_expiry = expiry
                
                logger.info(f"✓ New token generated successfully, expires at {expiry}")
                return access_token
            else:
                logger.error(f"Token generation failed: {token_data}")
                return None
                
        except Exception as e:
            logger.error(f"Error generating token: {e}")
            return None
    
    def get_valid_token(self) -> Optional[str]:
        """
        Get a valid access token, auto-refreshing if needed
        
        Returns:
            Valid access token or None if unavailable
        """
        # Check if current token is still valid
        if self.current_token and self.token_expiry:
            # Refresh if expiring within 1 hour
            time_until_expiry = self.token_expiry - datetime.now()
            
            if time_until_expiry.total_seconds() > 3600:  # More than 1 hour left
                return self.current_token
            else:
                logger.info(f"Token expiring soon ({time_until_expiry}), refreshing...")
        
        # Try to generate new token
        new_token = self._generate_new_token()
        if new_token:
            return new_token
        
        # Fall back to current token even if expiring soon
        if self.current_token:
            logger.warning("Using existing token (auto-refresh failed)")
            return self.current_token
        
        logger.error("No valid token available")
        return None
    
    def set_manual_token(self, token: str, expiry_hours: int = 24):
        """
        Manually set a token (for when auto-generation is not configured)
        
        Args:
            token: Access token
            expiry_hours: Hours until expiry (default 24)
        """
        self.current_token = token
        
        # Try to decode expiry from token
        expiry = self._decode_token_expiry(token)
        if not expiry:
            # Use provided expiry_hours
            expiry = datetime.now() + timedelta(hours=expiry_hours)
        
        self.token_expiry = expiry
        self._save_token_to_cache(token, expiry)
        
        logger.info(f"Manual token set, expires at {expiry}")
    
    def get_token_info(self) -> Dict[str, Any]:
        """Get information about current token"""
        if not self.current_token or not self.token_expiry:
            return {
                'status': 'no_token',
                'message': 'No token available'
            }
        
        time_until_expiry = self.token_expiry - datetime.now()
        
        if time_until_expiry.total_seconds() <= 0:
            return {
                'status': 'expired',
                'message': 'Token has expired',
                'expiry': self.token_expiry.isoformat()
            }
        
        hours_left = time_until_expiry.total_seconds() / 3600
        
        return {
            'status': 'valid',
            'message': f'Token valid for {hours_left:.1f} hours',
            'expiry': self.token_expiry.isoformat(),
            'hours_remaining': hours_left,
            'auto_refresh_enabled': bool(self.pin and self.totp_secret)
        }


# Global token manager instance
_token_manager = None

def get_token_manager(client_id: str, pin: Optional[str] = None, 
                     totp_secret: Optional[str] = None) -> DhanTokenManager:
    """Get or create global token manager instance"""
    global _token_manager
    
    if _token_manager is None:
        _token_manager = DhanTokenManager(client_id, pin, totp_secret)
    
    return _token_manager
