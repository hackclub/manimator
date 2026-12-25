from manim import *


class InspectorDemo(Scene):
    def construct(self):
        title = Text("Hello", font_size=56).move_to(UP * 2.5)
        ball = Circle(color=BLUE, fill_opacity=0.4).move_to(LEFT * 3)
        square = Square(color=YELLOW)
        star = Star(color=PURPLE, fill_opacity=0.6).move_to(RIGHT * 3)
        arrow = Arrow(LEFT, RIGHT)
        self.play(Write(title))
        self.play(Create(ball), FadeIn(square), run_time=2)
        self.wait()
        self.play(ball.animate.shift(RIGHT * 2), Rotate(square, angle=PI / 2))
        self.play(LaggedStart(FadeIn(star), Create(arrow), lag_ratio=0.25))
        self.play(FadeOut(title))
        self.play(Indicate(star), FadeOut(ball))
        self.wait()
