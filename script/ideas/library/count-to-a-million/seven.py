from manim import *
import math, random


class CountingToAMillion(Scene):
    def construct(self):
        in_ten_seconds = 10  # how far you get counting out loud in ten seconds

        # ── Which ones have a 7
        def has_seven(n):
            return "7" in str(n)

        # ── Counting them
        # numbers with no 7 at all: 9 choices for every digit (0 to 9 without the 7), six digits
        no_seven = 9 ** 6  # this counts 000000 too, which stands in for 1,000,000 (no 7 in it either)
        with_seven = 1000000 - no_seven
        up_to_1000 = sum(has_seven(n) for n in range(1, 1001))
        days = with_seven / (in_ten_seconds / 10) / 86400

        # ── The first hundred
        numbers = VGroup(*[Text(str(n), font_size=22, color=DARK_GRAY) for n in range(1, 101)])
        for i, number in enumerate(numbers):  # ten to a row
            number.move_to([-6.3 + (i % 10) * 0.62, 2.6 - (i // 10) * 0.58, 0])
        sevens = [number for n, number in zip(range(1, 101), numbers) if has_seven(n)]

        # ── Playing it
        self.play(FadeIn(numbers, lag_ratio=0.01), run_time=1.5)
        self.play(Write(Text("only say the ones with a 7", font_size=30).move_to([3.6, 2.6, 0])))
        self.play(LaggedStart(*[number.animate.set_color(YELLOW).scale(1.3) for number in sevens], lag_ratio=0.25), run_time=3)
        self.play(Write(Text(f"up to 100: {len(sevens)} of them", font_size=30, color=YELLOW).move_to([3.6, 1.6, 0])))
        self.play(Write(Text(f"up to 1,000: {up_to_1000}", font_size=30, color=YELLOW).move_to([3.6, 0.8, 0])))
        self.play(Write(Text(f"up to a million: {with_seven:,}", font_size=30, color=YELLOW).move_to([3.6, 0, 0])))
        self.play(Write(Text(f"that's {with_seven / 10000:.0f}% of them", font_size=36, color=RED).move_to([3.6, -1.1, 0])))
        self.play(Write(Text(f"just those: {days:.1f} days", font_size=30, color=GRAY).move_to([3.6, -2.1, 0])))
        self.wait(2)
