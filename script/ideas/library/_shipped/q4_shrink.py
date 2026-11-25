from manim import *
import math, random


class PizzaMath(Scene):
    # Is one large pizza more than two smalls?
    # What if the large keeps shrinking?
    # Scene two: shrink the large an inch at a time, with both amounts as bars next to it.
    def construct(self):
        large = 18  # inches
        crust = 0  # inches nobody eats
        large_price = 19  # dollars

        # ── The title card
        title = Text("Pizza Math", font_size=48)
        if title.width > 12:
            title.scale_to_fit_width(12)
        self.play(Write(title))
        self.wait()
        self.play(FadeOut(title))

        # ── Drawing a pizza
        inch = 2.1 / 9  # the radius of an 18-inch pizza is 2.1 here

        def pizza(diameter, where):
            pie = VGroup()
            radius = diameter / 2 * inch
            if crust:
                pie.add(Circle(radius=radius, stroke_color=LIGHT_BROWN, fill_color=LIGHT_BROWN, fill_opacity=0.7))
                radius = max(0.12, radius - crust * inch)
            pie.add(Circle(radius=radius, color=YELLOW, fill_opacity=0.3))
            for x, y in [(0.45, 0.3), (-0.4, 0.45), (-0.1, -0.5), (0.5, -0.35), (-0.6, -0.15), (0.05, 0.05)]:
                pie.add(Dot([x * radius, y * radius, 0], radius=radius * 0.13, color=RED))
            return pie.move_to(where)

        # ── The pizzas
        big = pizza(large, LEFT * 3.6)
        smalls = VGroup(pizza(12, RIGHT * 1.6), pizza(12, RIGHT * 4.8))

        # ── Playing it
        self.play(GrowFromCenter(big))
        self.play(Write(Text(f"one {large}-inch", font_size=37).move_to([-3.6, 3, 0])))
        self.play(GrowFromCenter(smalls[0]), GrowFromCenter(smalls[1]), FadeIn(Text("or", font_size=40, color=GRAY).move_to([-0.6, 0, 0])))
        self.play(Write(Text("two 12-inch", font_size=37).move_to([3.2, 3, 0])))
        self.play(big.animate.scale(0.72), run_time=2, rate_func=there_and_back)
        self.play(Write(Text("how big does the large have to be to win?", font_size=33, color=YELLOW).move_to([0, -3.4, 0])))
        self.wait(2)
