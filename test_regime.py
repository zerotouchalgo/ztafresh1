import sys
import os

sys.path.append('c:\\homelab3\\openalgo')

from services.regime_intelligence_service import get_regime_intelligence

try:
    print("Testing get_regime_intelligence...")
    success, resp, code = get_regime_intelligence("NIFTY", "NFO", "28MAR25", "TESTKEY")
    print(f"Success: {success}")
    print(f"Resp keys: {resp.keys()}")
    if "trade_guidance" in resp:
        print(f"Trade Guidance: {resp['trade_guidance']}")
    else:
        print("MISSING trade_guidance in response.")
except Exception as e:
    import traceback
    traceback.print_exc()
