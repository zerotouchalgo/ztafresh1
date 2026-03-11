"""
Support/Resistance Calculator Service

Calculates various support and resistance levels using pure mathematical formulas:
- Classic Pivot Points (R1, R2, R3, S1, S2, S3)
- ATR-based levels
- Central Pivot Range (CPR)
- Opening Range Breakout (ORB)
- Expected Daily Range
"""

import math
from typing import Dict, Any, Optional, List
from datetime import datetime, timedelta
import pytz
from utils.logging import get_logger

logger = get_logger(__name__)


class SupportResistanceService:
    """Service for calculating support and resistance levels"""
    
    def __init__(self):
        self.ist = pytz.timezone('Asia/Kolkata')
    
    def calculate_classic_pivots(self, high: float, low: float, close: float) -> Dict[str, float]:
        """
        Calculate classic pivot points
        
        Formula:
        - Pivot = (High + Low + Close) / 3
        - R1 = (2 * Pivot) - Low
        - R2 = Pivot + (High - Low)
        - R3 = High + 2 * (Pivot - Low)
        - S1 = (2 * Pivot) - High
        - S2 = Pivot - (High - Low)
        - S3 = Low - 2 * (High - Pivot)
        """
        try:
            pivot = (high + low + close) / 3
            
            r1 = (2 * pivot) - low
            r2 = pivot + (high - low)
            r3 = high + 2 * (pivot - low)
            
            s1 = (2 * pivot) - high
            s2 = pivot - (high - low)
            s3 = low - 2 * (high - pivot)
            
            return {
                'pivot': round(pivot, 2),
                'r1': round(r1, 2),
                'r2': round(r2, 2),
                'r3': round(r3, 2),
                's1': round(s1, 2),
                's2': round(s2, 2),
                's3': round(s3, 2)
            }
        except Exception as e:
            logger.error(f"Error calculating classic pivots: {e}")
            return {}
    
    def calculate_cpr(self, high: float, low: float, close: float) -> Dict[str, float]:
        """
        Calculate Central Pivot Range (CPR)
        
        Formula:
        - Pivot = (High + Low + Close) / 3
        - BC (Bottom Central) = (High + Low) / 2
        - TC (Top Central) = (Pivot - BC) + Pivot
        """
        try:
            pivot = (high + low + close) / 3
            bc = (high + low) / 2
            tc = (pivot - bc) + pivot
            
            width = tc - bc
            width_percent = (width / pivot) * 100 if pivot > 0 else 0
            
            return {
                'tc': round(tc, 2),
                'pivot': round(pivot, 2),
                'bc': round(bc, 2),
                'width': round(width, 2),
                'width_percent': round(width_percent, 2)
            }
        except Exception as e:
            logger.error(f"Error calculating CPR: {e}")
            return {}
    
    def calculate_atr_levels(self, high: float, low: float, close: float, 
                            atr: float, current_price: float) -> Dict[str, Any]:
        """
        Calculate ATR-based support and resistance levels
        
        Formula:
        - R1 = Current Price + ATR
        - R2 = Current Price + (2 * ATR)
        - R3 = Current Price + (3 * ATR)
        - S1 = Current Price - ATR
        - S2 = Current Price - (2 * ATR)
        - S3 = Current Price - (3 * ATR)
        """
        try:
            r1 = current_price + atr
            r2 = current_price + (2 * atr)
            r3 = current_price + (3 * atr)
            
            s1 = current_price - atr
            s2 = current_price - (2 * atr)
            s3 = current_price - (3 * atr)
            
            return {
                'atr': round(atr, 2),
                'r1': round(r1, 2),
                'r2': round(r2, 2),
                'r3': round(r3, 2),
                's1': round(s1, 2),
                's2': round(s2, 2),
                's3': round(s3, 2)
            }
        except Exception as e:
            logger.error(f"Error calculating ATR levels: {e}")
            return {}
    
    def calculate_atr(self, high_low_close_data: List[Dict[str, float]], period: int = 14) -> float:
        """
        Calculate Average True Range (ATR)
        
        Formula:
        - True Range = max(High - Low, abs(High - Previous Close), abs(Low - Previous Close))
        - ATR = Average of True Ranges over period
        """
        try:
            if len(high_low_close_data) < period:
                # Fallback: use simple range
                if high_low_close_data:
                    latest = high_low_close_data[-1]
                    return latest['high'] - latest['low']
                return 0
            
            true_ranges = []
            for i in range(1, len(high_low_close_data)):
                current = high_low_close_data[i]
                previous = high_low_close_data[i-1]
                
                tr = max(
                    current['high'] - current['low'],
                    abs(current['high'] - previous['close']),
                    abs(current['low'] - previous['close'])
                )
                true_ranges.append(tr)
            
            # Take last 'period' true ranges
            recent_trs = true_ranges[-period:]
            atr = sum(recent_trs) / len(recent_trs)
            
            return round(atr, 2)
        except Exception as e:
            logger.error(f"Error calculating ATR: {e}")
            return 0
    
    def calculate_orb_levels(self, open_price: float, high: float, low: float, 
                            orb_percent: float = 0.5) -> Dict[str, float]:
        """
        Calculate Opening Range Breakout (ORB) levels
        
        Formula:
        - ORB High = High of first X minutes
        - ORB Low = Low of first X minutes
        - ORB Range = ORB High - ORB Low
        - Breakout Long = ORB High + (ORB Range * orb_percent)
        - Breakout Short = ORB Low - (ORB Range * orb_percent)
        """
        try:
            orb_range = high - low
            
            breakout_long = high + (orb_range * orb_percent)
            breakout_short = low - (orb_range * orb_percent)
            
            return {
                'orb_high': round(high, 2),
                'orb_low': round(low, 2),
                'orb_range': round(orb_range, 2),
                'breakout_long': round(breakout_long, 2),
                'breakout_short': round(breakout_short, 2),
                'orb_percent': orb_percent
            }
        except Exception as e:
            logger.error(f"Error calculating ORB levels: {e}")
            return {}
    
    def calculate_expected_range(self, atr: float, current_price: float) -> Dict[str, float]:
        """
        Calculate expected daily range based on ATR
        
        Formula:
        - Expected High = Current Price + ATR
        - Expected Low = Current Price - ATR
        - Expected Range = 2 * ATR
        """
        try:
            expected_high = current_price + atr
            expected_low = current_price - atr
            expected_range = 2 * atr
            
            range_percent = (expected_range / current_price) * 100 if current_price > 0 else 0
            
            return {
                'expected_high': round(expected_high, 2),
                'expected_low': round(expected_low, 2),
                'expected_range': round(expected_range, 2),
                'range_percent': round(range_percent, 2)
            }
        except Exception as e:
            logger.error(f"Error calculating expected range: {e}")
            return {}
    
    def get_nearest_level(self, current_price: float, levels: Dict[str, float]) -> Dict[str, Any]:
        """
        Find nearest support and resistance levels
        """
        try:
            supports = {k: v for k, v in levels.items() if v < current_price and k.startswith('s')}
            resistances = {k: v for k, v in levels.items() if v > current_price and k.startswith('r')}
            
            nearest_support = max(supports.items(), key=lambda x: x[1]) if supports else None
            nearest_resistance = min(resistances.items(), key=lambda x: x[1]) if resistances else None
            
            result = {}
            
            if nearest_support:
                distance = current_price - nearest_support[1]
                distance_percent = (distance / current_price) * 100
                result['nearest_support'] = {
                    'level': nearest_support[0],
                    'price': nearest_support[1],
                    'distance': round(distance, 2),
                    'distance_percent': round(distance_percent, 2)
                }
            
            if nearest_resistance:
                distance = nearest_resistance[1] - current_price
                distance_percent = (distance / current_price) * 100
                result['nearest_resistance'] = {
                    'level': nearest_resistance[0],
                    'price': nearest_resistance[1],
                    'distance': round(distance, 2),
                    'distance_percent': round(distance_percent, 2)
                }
            
            return result
        except Exception as e:
            logger.error(f"Error finding nearest levels: {e}")
            return {}
    
    def calculate_all_levels(self, market_data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Calculate all support/resistance levels for given market data
        
        Args:
            market_data: Dict with keys: high, low, close, open, current_price, atr (optional)
        
        Returns:
            Dict with all calculated levels
        """
        try:
            high = market_data.get('high', 0)
            low = market_data.get('low', 0)
            close = market_data.get('close', 0)
            open_price = market_data.get('open', 0)
            current_price = market_data.get('current_price', close)
            
            # Calculate ATR if not provided
            atr = market_data.get('atr')
            if not atr:
                # Fallback: use 1% of current price as ATR estimate
                atr = current_price * 0.01
            
            # Calculate all levels
            classic_pivots = self.calculate_classic_pivots(high, low, close)
            cpr = self.calculate_cpr(high, low, close)
            atr_levels = self.calculate_atr_levels(high, low, close, atr, current_price)
            orb_levels = self.calculate_orb_levels(open_price, high, low)
            expected_range = self.calculate_expected_range(atr, current_price)
            
            # Find nearest levels
            all_levels = {**classic_pivots, **atr_levels}
            nearest = self.get_nearest_level(current_price, all_levels)
            
            return {
                'timestamp': datetime.now(self.ist).isoformat(),
                'current_price': round(current_price, 2),
                'classic_pivots': classic_pivots,
                'cpr': cpr,
                'atr_levels': atr_levels,
                'orb_levels': orb_levels,
                'expected_range': expected_range,
                'nearest_levels': nearest,
                'market_data': {
                    'high': round(high, 2),
                    'low': round(low, 2),
                    'close': round(close, 2),
                    'open': round(open_price, 2)
                }
            }
        except Exception as e:
            logger.error(f"Error calculating all levels: {e}")
            return {}


# Global instance
support_resistance_service = SupportResistanceService()
