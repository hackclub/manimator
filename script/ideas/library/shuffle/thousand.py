from manim import *
import math, random


class ShuffledEnough(Scene):
    def construct(self):
        shuffles = 3  # how many times you riffle before you deal
        cards = 1000  # about 19 decks stacked together

        # ── How far from mixed?
        # 1 means you could still tell it from a fair shuffle every time, 0 means you never could.
        # The exact sum is from Bayer and Diaconis (1992); it only cares how many runs of cards are still in order.
        def unmixed(deck, riffles):
            a = 2 ** riffles
            middle, spread = (deck + 1) / 2, math.sqrt((deck + 1) / 12)
            total, weight = 0, 0
            for runs in range(1, deck + 1):
                share = math.exp(-((runs - middle) / spread) ** 2 / 2)  # how common decks with this many runs are
                weight += share
                if a < runs:
                    ratio = 0  # riffles can't make this many runs yet
                else:
                    ratio = math.exp(min(50, math.lgamma(a + deck - runs + 1) - math.lgamma(a - runs + 1) - deck * math.log(a)))
                total += share * max(0, 1 - ratio)
            return min(1, total / weight)

        def enough(deck):  # the first count that's past halfway to mixed
            for riffles in range(1, 30):
                if unmixed(deck, riffles) < 0.5:
                    return riffles

        # ── The graph
        top = max(16, enough(cards) + 3)
        axes = Axes(x_range=[0, top, 2], y_range=[0, 1, 0.5], x_length=10.5, y_length=3.8).move_to([0.4, -0.9, 0])
        x_label = Text("riffle shuffles", font_size=28, color=GRAY).next_to(axes, DOWN, buff=0.6)
        y_label = Text("still unmixed", font_size=28, color=GRAY).next_to(axes.c2p(0, 1), UP, buff=0.25)

        half = DashedLine(axes.c2p(0, 0.5), axes.c2p(top, 0.5), color=DARK_GRAY)  # past here counts as mixed

        def curve(deck, colour):
            points = [axes.c2p(riffles, unmixed(deck, riffles)) for riffles in range(0, top + 1)]
            return VMobject(color=colour, stroke_width=5).set_points_as_corners(points)

        small, big = enough(52), enough(cards)
        yours = DashedLine(axes.c2p(shuffles, 0), axes.c2p(shuffles, 1), color=TEAL)

        # ── Playing it
        self.play(Create(axes), Write(x_label), Write(y_label))
        self.add(half)
        self.play(Create(yours), Write(Text(f"your {shuffles}", font_size=28, color=TEAL).next_to(yours, DOWN, buff=0.15)))
        self.play(Create(curve(52, BLUE)), run_time=2)
        self.play(Write(Text(f"52 cards: {small} shuffles", font_size=32, color=BLUE).move_to([3.4, 2.5, 0])))
        self.play(Create(curve(cards, RED)), run_time=2)
        self.play(Write(Text(f"{cards} cards: {big} shuffles", font_size=32, color=RED).move_to([3.4, 1.8, 0])))
        self.wait(1)
        self.play(Write(Text(f"{cards / 52:.1f} times the cards, {big / small:.1f} times the shuffles", font_size=30, color=YELLOW).move_to([0, 3.4, 0])))
        self.wait(2)
