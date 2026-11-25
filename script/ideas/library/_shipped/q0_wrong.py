from manim import *
import math, random


class TheCursedCircle(Scene):
    # Why is a Minecraft circle a lie?
    # What if you hunt down the most wrong blocks?
    # Scene two: zoom right in on one red block and measure how far it pokes out.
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
        # each row of blocks is one long green bar…
        blocks, count = VGroup(), 0
        for j in spots:
            row = [i for i in spots if inside(i, j)]
            if row:
                count += len(row)
                bar = Rectangle(width=len(row) * cell, height=cell, stroke_width=0, fill_color=GREEN, fill_opacity=1)
                blocks.add(bar.move_to((at(row[0], j) + at(row[-1], j)) / 2))

        # …with the seams between blocks drawn over the bars, one line per column and per row
        seams = VMobject(stroke_color=BLACK, stroke_width=1)
        for k in spots:
            down = [j for j in spots if inside(k, j) and inside(k + 1, j)]  # the seam right of column k
            if down:
                a, b = at(k, down[0]) + (RIGHT + DOWN) * cell / 2, at(k, down[-1]) + (RIGHT + UP) * cell / 2
                seams.append_points([a, a, b, b])
            across = [i for i in spots if inside(i, k) and inside(i, k + 1)]  # the seam above row k
            if across:
                a, b = at(across[0], k) + (LEFT + UP) * cell / 2, at(across[-1], k) + (RIGHT + UP) * cell / 2
                seams.append_points([a, a, b, b])
        blocks.add(seams)

        # the blocks whose far corner pokes furthest out of the true circle
        for i in spots:
            for j in spots:
                if inside(i, j) and math.hypot(abs(i + off) + 0.5, abs(j + off) + 0.5) - n > 0.25:
                    blocks.add(Square(side_length=cell, stroke_color=BLACK, stroke_width=1, fill_color=RED, fill_opacity=1).move_to(at(i, j)))

        # ── The circle and the labels
        circle = Circle(radius=2.7, color=WHITE, stroke_width=2).move_to(center)
        width = Text(f"{blocks_wide} blocks wide", font_size=37).move_to([3.8, 1.3, 0])
        count = Text(f"{count} blocks", font_size=31, color=GRAY).move_to([3.8, 0.3, 0])
        ask = Text("red ones stick out the most", font_size=31, color=YELLOW).move_to([3.8, -1, 0])

        # ── Playing it
        self.play(Create(circle))
        self.play(FadeIn(blocks, lag_ratio=0.02), run_time=2)
        self.play(Write(width), Write(count))
        self.play(Write(ask))
        self.wait(2)
