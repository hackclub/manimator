from manim import *
import math, random


class TheCursedCircle(Scene):
    # Why is a Minecraft circle a lie?
    # What if you only build the outline?
    # Scene two: double blocks_wide and count the ring again.
    def construct(self):
        blocks_wide = 24

        # ── The title card
        title = Text("The Cursed Circle", font_size=48)
        if title.width > 12:
            title.scale_to_fit_width(12)
        self.play(Write(title))
        self.wait()
        self.play(FadeOut(title))

        # ── The grid
        n = blocks_wide / 2
        off = 0 if blocks_wide % 2 else 0.5  # odd: a block dead centre; even: a corner there
        cell = 2.7 / n
        center = LEFT * 2.6
        reach = int(n) + 1
        spots = range(-reach, reach + 1)

        def inside(i, j):
            return (i + off) ** 2 + (j + off) ** 2 < n ** 2

        def at(i, j):  # the middle of block (i, j)
            return center + RIGHT * (i + off) * cell + UP * (j + off) * cell

        # ── The blocks
        def edge(i, j):
            return not (inside(i + 1, j) and inside(i - 1, j) and inside(i, j + 1) and inside(i, j - 1))

        blocks = VGroup(*[Square(side_length=cell, stroke_color=BLACK, stroke_width=1, fill_color=GREEN, fill_opacity=1).move_to(at(i, j))
                          for i in spots for j in spots if inside(i, j) and edge(i, j)])
        count = len(blocks)

        # ── The circle and the labels
        circle = Circle(radius=2.7, color=WHITE, stroke_width=2).move_to(center)
        width = Text(f"{blocks_wide} blocks wide", font_size=37).move_to([3.8, 1.3, 0])
        count = Text(f"{count} blocks in the ring", font_size=31, color=GRAY).move_to([3.8, 0.3, 0])
        ask = Text("that's all the ring takes", font_size=31, color=YELLOW).move_to([3.8, -1, 0])

        # ── Playing it
        self.play(Create(circle))
        self.play(FadeIn(blocks, lag_ratio=0.02), run_time=2)
        self.play(Write(width), Write(count))
        self.play(Write(ask))
        self.wait(2)
