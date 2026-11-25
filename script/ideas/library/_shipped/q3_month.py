from manim import *
import math, random


class BirthdayTwins(Scene):
    # Does anyone in my class share a birthday?
    # What if it only has to be the same month?
    # Scene two: add one friend at a time until it tips past half.
    def construct(self):
        people = 5

        # ── The title card
        title = Text("Birthday Twins", font_size=48)
        if title.width > 12:
            title.scale_to_fit_width(12)
        self.play(Write(title))
        self.wait()
        self.play(FadeOut(title))

        # ── The class
        days = 12
        center, radius = LEFT * 2.8, 2.7
        spots = [center + radius * np.array([math.cos(TAU * i / people + PI / 2), math.sin(TAU * i / people + PI / 2), 0]) for i in range(people)]
        dots = VGroup(*[Dot(spot, radius=0.16 if people <= 30 else 0.1, color=WHITE) for spot in spots])

        # ── Every pair
        # every pair that could share
        pairs = [(i, j) for i in range(people) for j in range(i + 1, people)]
        lines = VMobject(stroke_color=BLUE, stroke_width=1).set_opacity(min(0.5, 6 / people))
        for i, j in pairs:
            lines.append_points([spots[i], spots[i], spots[j], spots[j]])

        # ── The chance
        # the chance nobody matches, one person at a time
        nobody = 1
        for i in range(people):
            nobody *= (days - i) / days

        # ── Playing it
        self.play(FadeIn(dots, lag_ratio=0.05))
        self.play(Write(Text(f"you and {people - 1} friends", font_size=35).move_to([3.8, 2, 0])))
        self.play(Create(lines), run_time=2)
        self.play(Write(Text(f"{len(pairs)} pairs to check", font_size=31, color=BLUE).move_to([3.8, 1.1, 0])))
        self.play(Write(Text(f"chance two share a birth month: {round((1 - nobody) * 100)}%", font_size=31, color=YELLOW).move_to([3.8, 0, 0])))
        self.wait(2)
