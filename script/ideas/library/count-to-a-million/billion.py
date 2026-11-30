from manim import *
import math, random


class CountingToAMillion(Scene):
    def construct(self):
        in_ten_seconds = 10  # how far you get counting out loud in ten seconds
        age = 14  # how old you are when you start

        # ── The time
        per_second = in_ten_seconds / 10
        year = 365.25 * 24 * 60 * 60  # seconds in a year
        million_days = 1000000 / per_second / 86400
        billion_years = 1000000000 / per_second / year

        # ── One square, one year
        side, gap = 0.5, 0.1
        full = int(billion_years)

        def spot(i):  # ten years to a row
            return [-6.2 + (i % 10) * (side + gap) + side / 2, 1.9 - (i // 10) * (side + gap), 0]

        years = VGroup()
        for i in range(full):
            years.add(Square(side_length=side, stroke_width=0, fill_color=YELLOW, fill_opacity=0.85).move_to(spot(i)))
        # the bit of a year left over at the end
        left_over = billion_years - full
        if left_over > 0.02:
            last = Rectangle(width=side * left_over, height=side, stroke_width=0, fill_color=YELLOW, fill_opacity=0.85)
            years.add(last.move_to(spot(full), aligned_edge=LEFT).shift(LEFT * side / 2))

        # a million is only a sliver of the very first year
        million = Rectangle(width=max(0.03, side * million_days / 365.25), height=side, stroke_width=0, fill_color=BLUE, fill_opacity=1)
        million.move_to(spot(0), aligned_edge=LEFT).shift(LEFT * side / 2)
        outline = Square(side_length=side, color=GRAY, stroke_width=2).move_to(spot(0))

        label = Text(f"a million: {million_days:.0f} days", font_size=32, color=BLUE).move_to([-3.6, 3.3, 0])
        pointer = Arrow(label.get_bottom() + LEFT * 1.5, million.get_top(), buff=0.1, color=BLUE, stroke_width=4)

        # ── Playing it
        self.play(Create(outline), FadeIn(million))
        self.play(Write(label), GrowArrow(pointer))
        self.play(Write(Text("one square = one year", font_size=28, color=GRAY).move_to([3.6, 2.6, 0])))
        self.wait()
        self.play(LaggedStart(*[FadeIn(square) for square in years], lag_ratio=0.6), run_time=min(8, 1 + 0.25 * len(years)))
        self.add(million)  # back on top, so the sliver still shows
        self.play(Write(Text(f"a billion: {billion_years:.0f} years", font_size=38, color=YELLOW).move_to([3.6, 1.2, 0])))
        self.play(Write(Text("no sleep, no breaks", font_size=28, color=GRAY).move_to([3.6, 0.4, 0])))
        self.play(Write(Text(f"start at {age}, done at {age + billion_years:.0f}", font_size=34, color=RED).move_to([3.6, -0.8, 0])))
        self.wait(2)
