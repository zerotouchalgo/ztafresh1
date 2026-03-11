import requests
import xml.etree.ElementTree as ET
from typing import List, Dict
import logging
from core.runtime import llm

logger = logging.getLogger(__name__)

class NewsIntelligenceService:
    def __init__(self):
        self.sources = [
            "https://www.moneycontrol.com/rss/marketoutlook.xml",
            "https://www.moneycontrol.com/rss/latestnews.xml",
            "https://www.business-standard.com/rss/markets-106.rss"
        ]
        self.last_events = []

    def fetch_latest_news(self) -> List[Dict]:
        all_news = []
        for url in self.sources:
            try:
                response = requests.get(url, timeout=5)
                if response.status_code == 200:
                    root = ET.fromstring(response.content)
                    for item in root.findall('.//item')[:5]:  # Take top 5 from each
                        all_news.append({
                            'title': item.find('title').text,
                            'description': item.find('description').text if item.find('description') is not None else "",
                            'link': item.find('link').text
                        })
            except Exception as e:
                logger.error(f"Error fetching news from {url}: {e}")
        return all_news

    def score_news_impact(self, news_items: List[Dict]) -> Dict:
        if not news_items:
            return {'bias': 'Neutral', 'score': 0.0, 'sentiment': 'Neutral', 'events': []}

        # Combine titles for summary
        combined_text = "\n".join([f"- {item['title']}" for item in news_items[:8]])
        
        prompt = f"""
Analyze these Indian market news headlines. 
Score the aggregate impact for the next 4 hours of trading in NIFTY/BANKNIFTY.
Return only: BIAS: [Bullish/Bearish/Neutral] | SCORE: [-1 to 1] | REASON: [Short reason].

Headlines:
{combined_text}
"""
        try:
            # Using the LazyLLM generate
            result = llm.generate(prompt, max_new_tokens=64)
            logger.info(f"News LLM Analysis: {result}")
            
            # Simple parsing of LLM response
            bias = "Neutral"
            score = 0.0
            reason = "Market in equilibrium"
            
            if "Bullish" in result:
                bias = "Bullish"
                score = 0.5
            elif "Bearish" in result:
                bias = "Bearish"
                score = -0.5
            
            # Extract reason if possible
            if "REASON:" in result:
                reason = result.split("REASON:")[1].strip()

            return {
                'bias': bias,
                'score': score,
                'reason': reason,
                'events': news_items[:10]  # Return top 10 for the ticker
            }
        except Exception as e:
            logger.error(f"Error scoring news impact: {e}")
            return {'bias': 'Neutral', 'score': 0.0, 'sentiment': 'Neutral', 'events': news_items[:10]}

news_intelligence = NewsIntelligenceService()
