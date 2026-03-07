import torch
from airllm import AutoModel

class AirLLMEngine:
    def __init__(self):
        self.model = AutoModel.from_pretrained(
            'DindaMajesty/llama2-7b-srh-full'
        )

    def generate(self, prompt: str, max_new_tokens: int = 128) -> str:
        inputs = self.model.tokenizer(
            [prompt],
            return_tensors='pt',
            return_attention_mask=False
        )

        input_ids = inputs['input_ids'].cuda()

        with torch.no_grad():
            output = self.model.generate(
                input_ids,
                max_new_tokens=max_new_tokens,
                temperature=0.0,
                do_sample=False,
                use_cache=True
            )

        return self.model.tokenizer.decode(output[0], skip_special_tokens=True).splitlines()[0]


