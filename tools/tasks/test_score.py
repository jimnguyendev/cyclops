import unittest
from PIL import Image, ImageDraw
from score import batch_summary, compare, metrics, summarize


class ScoreTest(unittest.TestCase):
    def test_blank_or_shifted(self):
        page = Image.new('RGB', (900, 570), 'white')
        blank = metrics(page)
        ImageDraw.Draw(page).rectangle((100, 100, 399, 399), fill='red')
        expected = metrics(page)
        self.assertEqual(compare(expected, expected), {'edge': 1, 'mae': 0})
        self.assertEqual(compare(blank, expected)['edge'], 0)
        shifted = Image.new('RGB', page.size, 'white')
        shifted.paste(page, (12, 20))
        self.assertLess(compare(metrics(shifted), expected)['edge'], .1)

    def test_charge_failures(self):
        good = dict(passed=True, ms=30, cpuMs=20, tokens=15)
        bad = dict(passed=False, error='timeout', ms=1000, cpuMs=25, tokens=8)
        total = summarize([good, bad])
        self.assertEqual((total['ms'], total['msPerSuccess'], total['cpu'], total['tokens']), (30, 1030, 45, 23))
        self.assertIsNone(summarize([bad])['msPerSuccess'])

    def test_partial_batches(self):
        meta = dict(tabs=10, versions=['b'], rounds=2)
        rows = [dict(name='b', round=1, completed=10, ms=20), dict(name='b', round=2, completed=5, ms=40)]
        _, results = batch_summary(meta, rows)
        self.assertEqual(results['b']['msPerOrder'], 4)
        self.assertEqual(results['b']['full'], 1)
        with self.assertRaises(ValueError):
            batch_summary(meta, rows[:1])


if __name__ == '__main__':
    unittest.main()
