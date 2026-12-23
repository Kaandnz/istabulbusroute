"""Anlık servislerin cevabını uygulamanın beklediği biçime çevirme."""

import unittest
from unittest.mock import patch

from server import notices


class WeatherTest(unittest.TestCase):
    def test_keeps_the_24_hours_of_today(self):
        hourly = {
            "time": [f"2026-12-23T{h % 24:02d}:00" for h in range(48)],
            "temperature_2m": [float(h) for h in range(48)],
            "weather_code": [71] * 48,
            "wind_speed_10m": [5.0] * 48,
        }
        with patch.object(notices, "_json", return_value={"hourly": hourly}):
            weather = notices._weather()
        self.assertEqual(sorted(weather), ["code", "temp", "wind"])
        self.assertEqual([len(v) for v in weather.values()], [24, 24, 24])
        self.assertEqual(weather["temp"][23], 23.0)

    def test_service_down_keeps_last_known_value(self):
        answers = iter([{"temp": [9.0]}, OSError("kapalı")])

        def fetch():
            answer = next(answers)
            if isinstance(answer, Exception):
                raise answer
            return answer

        cached = notices.Cached(fetch, max_age=0, empty=None)
        self.assertEqual(cached.get(), {"temp": [9.0]})
        self.assertEqual(cached.get(), {"temp": [9.0]})


if __name__ == "__main__":
    unittest.main()
