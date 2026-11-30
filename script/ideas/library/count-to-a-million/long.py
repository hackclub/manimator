from manim import *
import math, random


class CountingToAMillion(Scene):
    def construct(self):
        in_ten_seconds = 10  # how far you get counting out loud in ten seconds

        # ── Syllables
        ONES = [0, 1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 3, 1, 2, 2, 2, 2, 3, 2, 2]  # one to nineteen
        TENS = [0, 0, 2, 2, 2, 2, 2, 3, 2, 2]  # twenty to ninety

        def syllables(n):  # how many syllables it takes to say n, for n from 1 to 999
            count = 0
            if n >= 100:
                count += ONES[n // 100] + 2  # "four hundred"
            rest = n % 100
            if rest >= 20:
                count += TENS[rest // 10] + ONES[rest % 10]  # "eighty-six"
            else:
                count += ONES[rest]
            return count

        # ── The time
        # your test: the syllables you got through in ten seconds
        per_second = sum(syllables(n) for n in range(1, in_ten_seconds + 1)) / 10
        up_to_999 = sum(syllables(n) for n in range(1, 1000))
        # every number below a million is "(0 to 999) thousand (0 to 999)",
        # so each part from 1 to 999 gets said a thousand times
        all_syllables = 1000 * up_to_999 + 1000 * (up_to_999 + 2 * 999) + 3  # +3: "one million"
        quick_days = 1000000 / (in_ten_seconds / 10) / 86400
        real_days = all_syllables / per_second / 86400

        # ── Two numbers, out loud
        def said(words, beats, color):
            group = VGroup()
            for word, beat in zip(words, beats):
                dots = VGroup(*[Dot(radius=0.09, color=color) for b in range(beat)]).arrange(RIGHT, buff=0.12)
                group.add(VGroup(Text(word, font_size=30), dots).arrange(DOWN, buff=0.18))
            return group.arrange(RIGHT, buff=0.3, aligned_edge=UP)

        short = said(["six"], [1], BLUE).move_to([0, 2.9, 0])
        long = said(["four", "hundred", "twelve", "thousand", "three", "hundred", "eighty-six"],
                    [1, 2, 1, 2, 1, 2, 3], RED).move_to([0, 1.5, 0])

        # ── The bars
        longest = 9.5
        left = -4.3
        quick_bar = Rectangle(width=longest * quick_days / real_days, height=0.55, stroke_width=0, fill_color=BLUE, fill_opacity=0.8)
        quick_bar.move_to([left, -0.5, 0], aligned_edge=LEFT)
        real_bar = Rectangle(width=longest, height=0.55, stroke_width=0, fill_color=RED, fill_opacity=0.8)
        real_bar.move_to([left, -1.6, 0], aligned_edge=LEFT)
        quick_label = Text("your test", font_size=28, color=BLUE).next_to(quick_bar, LEFT, buff=0.3)
        real_label = Text("out loud", font_size=28, color=RED).next_to(real_bar, LEFT, buff=0.3)

        # ── Playing it
        self.play(FadeIn(short, shift=DOWN * 0.2))
        self.play(LaggedStart(*[FadeIn(word, shift=DOWN * 0.2) for word in long], lag_ratio=0.4), run_time=2.5)
        self.wait()
        self.play(GrowFromEdge(quick_bar, LEFT), Write(quick_label))
        self.play(Write(Text(f"{quick_days:.0f} days", font_size=30).next_to(quick_bar, RIGHT, buff=0.3)))
        self.play(GrowFromEdge(real_bar, LEFT), Write(real_label), run_time=3, rate_func=linear)
        self.play(Write(Text(f"{real_days:.0f} days", font_size=30).next_to(real_bar, DOWN, buff=0.25, aligned_edge=RIGHT)))
        self.play(Write(Text(f"{real_days / quick_days:.0f} times as long", font_size=38, color=YELLOW).move_to([0, -3.2, 0])))
        self.wait(2)
