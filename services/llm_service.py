from core.runtime import llm

def explain_signal(signal: dict) -> str:
    prompt = f"""
You are a trading assistant.

Signal data:
{signal}

Explain the trade decision in one sentence.
"""
    return llm.generate(prompt, max_new_tokens=40)