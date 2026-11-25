from manim import *
import math, random


class NothingButNet(Scene):
    # What's the best angle to shoot a basketball?
    # What if you were a foot taller?
    # Scene two: raise the shooter a few inches at a time and watch the best arc.
    def construct(self):
        shooter_height = 66  # inches
        feet_out = 15  # the free-throw line
        gravity = 1  # of Earth's

        # ── The title card
        title = Text("Nothing but Net", font_size=48)
        if title.width > 12:
            title.scale_to_fit_width(12)
        self.play(Write(title))
        self.wait()
        self.play(FadeOut(title))

        # ── The court and the shooter
        shooter_height = shooter_height + 12  # a foot taller
        floor = -2.9
        hand = np.array([-4.2 - (feet_out - 15) / 17 * 2.6, -2 + (shooter_height / 12 - 5.5) * 0.41, 0])
        rim = np.array([4.6, 1.2, 0])

        self.add(Line([-7, floor, 0], [7, floor, 0], color=DARK_GRAY))
        self.add(Line([5, floor, 0], [5, 2.5, 0], color=GRAY), Line([4, 1.2, 0], [5, 1.2, 0], color=RED, stroke_width=6))
        shooter = VGroup(Line([hand[0] - 0.25, floor, 0], hand + LEFT * 0.25 + DOWN * 0.15, stroke_width=5), Dot(hand + LEFT * 0.25 + UP * 0.1, radius=0.22))
        self.play(FadeIn(shooter))
        self.play(Write(Text(f"if you were a foot taller", font_size=31).move_to([-1, 3.4, 0])))

        # ── Three ways in
        # each arc leaves the hand at its angle and drops through the rim
        for angle, color in [(36, BLUE), (45, YELLOW), (55, GREEN)]:
            slope, across, rise = math.tan(angle * DEGREES), rim[0] - hand[0], rim[1] - hand[1]
            bend = (slope * across - rise) / across ** 2
            arc = ParametricFunction(lambda x: hand + np.array([x, slope * x - bend * x * x, 0]), t_range=(0, across), color=color)
            ball = Dot(hand, radius=0.26, color=ORANGE)
            # weaker gravity: the same arc, flown slower
            self.play(Create(arc), MoveAlongPath(ball, arc), run_time=min(4, 1.4 / math.sqrt(gravity)), rate_func=linear)
            self.play(FadeOut(ball), arc.animate.set_stroke(opacity=0.45), FadeIn(Text(f"{angle}°", font_size=27, color=color).next_to(arc.point_from_proportion(0.3), UP)))

        # ── The question
        self.play(Write(Text("three ways in. Which one drops through cleanest?", font_size=29, color=GRAY).move_to([0, -3.5, 0])))
        self.wait(2)
