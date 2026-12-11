from manim import *


class FeatureDemo(Scene):
    def construct(self):
        # --- Title -------------------------------------------------------------------------------------------
        title = Text("Manimator", font_size=72)
        subtitle = Text("manim, right in your browser", font_size=32, color=BLUE).next_to(title, DOWN)
        self.play(Write(title))
        self.play(FadeIn(subtitle, shift=UP * 0.5))
        self.wait(1)
        self.play(FadeOut(title, shift=UP), FadeOut(subtitle, shift=UP))

        # The caption at the top says what each part shows
        caption = Text("Type Python. The video runs as you type.", font_size=30).to_edge(UP)
        self.play(Write(caption))
        code_box = RoundedRectangle(width=7, height=2.2, corner_radius=0.2, color=GREY, fill_opacity=0.15)
        code_line = Text("self.play(Create(circle))", font_size=30, color=YELLOW).move_to(code_box)
        self.play(Create(code_box), Write(code_line))
        self.wait(1)
        self.play(FadeOut(code_box), FadeOut(code_line))

        # --- Shapes: each one its own row on the timeline ----------------------------------------------------
        self.play(Transform(caption, Text("Every shape you make gets its own row on the timeline.", font_size=30).to_edge(UP)))
        circle = Circle(radius=0.8, color=BLUE, fill_opacity=0.5)
        square = Square(side_length=1.5, color=GREEN, fill_opacity=0.5)
        triangle = Triangle(color=YELLOW, fill_opacity=0.5).scale(0.9)
        star = Star(color=PINK, fill_opacity=0.5).scale(0.8)
        hexagon = RegularPolygon(n=6, color=ORANGE, fill_opacity=0.5).scale(0.8)
        shapes = VGroup(circle, square, triangle, star, hexagon).arrange(RIGHT, buff=0.6)
        self.play(Create(circle), Create(square), Create(triangle), Create(star), Create(hexagon))
        self.wait(0.5)

        # --- Animations: each play() a block, each animation a clip ------------------------------------------
        self.play(Transform(caption, Text("Each self.play() is a block. Click a clip to change it.", font_size=30).to_edge(UP)))
        self.play(circle.animate.shift(UP * 1.5), Rotate(square, angle=PI / 2), run_time=1.5)
        self.play(Indicate(triangle, color=WHITE), Wiggle(star), Circumscribe(hexagon, color=WHITE))
        self.play(circle.animate.shift(DOWN * 1.5).set_color(TEAL), Transform(square, Circle(radius=0.75, color=GREEN, fill_opacity=0.5).move_to(square)))
        self.wait(0.5)

        # --- Groups -------------------------------------------------------------------------------------------
        self.play(Transform(caption, Text("Group them: staggered, together, or in turn.", font_size=30).to_edge(UP)))
        self.play(LaggedStart(
            circle.animate.shift(DOWN * 1.2),
            square.animate.shift(DOWN * 1.2),
            triangle.animate.shift(DOWN * 1.2),
            star.animate.shift(DOWN * 1.2),
            hexagon.animate.shift(DOWN * 1.2),
            lag_ratio=0.25,
        ))
        self.play(Succession(
            Flash(circle, color=BLUE),
            Flash(square, color=GREEN),
            Flash(triangle, color=YELLOW),
            Flash(star, color=PINK),
            Flash(hexagon, color=ORANGE),
            run_time=2.5,
        ))
        self.play(AnimationGroup(*[FadeOut(s, shift=DOWN) for s in [circle, square, triangle, star, hexagon]]))

        # --- Text and math ------------------------------------------------------------------------------------
        self.play(Transform(caption, Text("Text and LaTeX, written stroke by stroke.", font_size=30).to_edge(UP)))
        euler = MathTex(r"e^{i\pi} + 1 = 0", font_size=72)
        self.play(Write(euler))
        pythagoras = MathTex(r"a^2 + b^2 = c^2", font_size=72, color=YELLOW)
        self.play(Transform(euler, pythagoras))
        self.wait(0.5)
        self.play(FadeOut(euler))

        # --- Graphs and moving values -------------------------------------------------------------------------
        self.play(Transform(caption, Text("Graphs, and values that drive everything around them.", font_size=30).to_edge(UP)))
        axes = Axes(x_range=[0, 6.5, 1], y_range=[-1.5, 1.5, 1], x_length=9, y_length=4).shift(DOWN * 0.5)
        wave = axes.plot(lambda x: np.sin(x), color=BLUE)
        area = axes.get_area(wave, x_range=[0, PI], color=BLUE, opacity=0.3)
        self.play(Create(axes))
        self.play(Create(wave), FadeIn(area))
        x = ValueTracker(0)
        dot = always_redraw(lambda: Dot(axes.c2p(x.get_value(), np.sin(x.get_value())), color=YELLOW))
        readout = always_redraw(lambda: DecimalNumber(round(np.sin(x.get_value()), 2) + 0, num_decimal_places=2, color=YELLOW).next_to(dot, UP))
        self.add(dot, readout)
        self.play(x.animate.set_value(2 * PI), run_time=3, rate_func=smooth)
        self.wait(0.5)

        # --- The camera ----------------------------------------------------------------------------------------
        self.play(Transform(caption, Text("Move the camera to look closer.", font_size=30).to_edge(UP)))
        self.play(self.camera.frame.animate.scale(0.5).move_to(dot), run_time=1.5)
        self.wait(0.5)
        self.play(self.camera.frame.animate.scale(2).move_to(ORIGIN), run_time=1.5)
        self.play(FadeOut(axes), FadeOut(wave), FadeOut(area), FadeOut(dot), FadeOut(readout))

        # --- Done --------------------------------------------------------------------------------------------
        self.play(Transform(caption, Text("Then export it as an MP4.", font_size=30).to_edge(UP)))
        made = Text("Made with Manimator", font_size=56)
        club = Text("a Hack Club project", font_size=30, color=BLUE).next_to(made, DOWN)
        self.play(Write(made), FadeIn(club, shift=UP * 0.3))
        self.wait(2)
