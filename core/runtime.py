class LazyLLM:
    def __init__(self):
        self._engine = None

    def generate(self, *args, **kwargs):
        if self._engine is None:
            from llm.airllm_engine import AirLLMEngine
            self._engine = AirLLMEngine()
        return self._engine.generate(*args, **kwargs)

llm = LazyLLM()
