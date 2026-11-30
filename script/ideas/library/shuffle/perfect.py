from manim import *
import math, random


class ShuffledEnough(Scene):
    def construct(self):
        shuffles = 3  # how many times you riffle before you deal

        # ── The deck
        # 52 cards seen from the side, coloured like a rainbow so you can see where each one started
        colours = color_gradient([RED, ORANGE, YELLOW, GREEN, TEAL, BLUE, PURPLE], 52)
        deck = [Rectangle(width=0.17, height=2.2, stroke_width=0, fill_color=colour, fill_opacity=1) for colour in colours]
        start = list(deck)

        def spot(place):  # where the card in this place sits on screen
            return [-5.61 + place * 0.22, -0.4, 0]

        for place, card in enumerate(deck):
            card.move_to(spot(place))

        # ── A perfect shuffle
        # cut it exactly in half, then drop one card from each half in turn, starting with the top half
        def perfect(deck):
            top, bottom = deck[:26], deck[26:]
            mixed = []
            for a, b in zip(top, bottom):
                mixed += [a, b]
            return mixed

        # ── Playing it
        self.play(LaggedStart(*[FadeIn(card, shift=UP * 0.3) for card in deck], lag_ratio=0.05), run_time=2)
        self.play(Write(Text("a perfect shuffle, every time", font_size=36).move_to([0, 3.1, 0])))
        count = Text("", font_size=32)
        for turn in range(1, max(shuffles, 8) + 1):
            # split the halves apart, then let them fall together
            self.play(*[card.animate.shift(UP * 0.5 if place < 26 else DOWN * 0.5) for place, card in enumerate(deck)], FadeOut(count), run_time=0.4)
            deck = perfect(deck)
            new_count = Text(f"shuffle {turn}", font_size=32, color=GRAY).move_to([0, 2.2, 0])
            self.play(*[card.animate.move_to(spot(place)) for place, card in enumerate(deck)], FadeIn(new_count), run_time=0.8)
            count = new_count
            if turn == shuffles:
                self.play(Write(Text(f"your {shuffles}", font_size=32, color=TEAL).move_to([-4.5, -2.4, 0])), run_time=0.6)
            if deck == start:
                self.play(Write(Text(f"shuffle {turn}: back where it started", font_size=34, color=YELLOW).move_to([1.5, -2.4, 0])))
                self.wait(1)
        self.wait(2)
