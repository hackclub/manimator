from manim import *
import math, random


class ShuffledEnough(Scene):
    def construct(self):
        shuffles = 3  # how many times you riffle before you deal
        packet = 5  # about how many cards you slide off at a time in an overhand shuffle

        # ── Two decks
        # 52 cards seen from the side, coloured like a rainbow so you can see where each one started
        random.seed(52)
        colours = color_gradient([RED, ORANGE, YELLOW, GREEN, TEAL, BLUE, PURPLE], 52)

        def new_deck(height):
            deck = [Rectangle(width=0.17, height=1.5, stroke_width=0, fill_color=colour, fill_opacity=1) for colour in colours]
            for place, card in enumerate(deck):
                card.move_to(spot(place, height))
            return deck

        def spot(place, height):  # where the card in this place sits on screen
            return [-5.61 + place * 0.22, height, 0]

        riffled, overhanded = new_deck(1.3), new_deck(-2.3)

        # ── A riffle shuffle
        # cut near the middle, then let cards drop from each half, more likely from the bigger pile
        def riffle(deck):
            cut = sum(random.random() < 0.5 for card in deck)
            left, right, mixed = deck[:cut], deck[cut:], []
            while left or right:
                if random.random() < len(left) / (len(left) + len(right)):
                    mixed.append(left.pop(0))
                else:
                    mixed.append(right.pop(0))
            return mixed

        # ── An overhand shuffle
        # slide small packets off the top into your other hand: each packet lands on the one before
        def overhand(deck):
            packets = [[deck[0]]]
            for card in deck[1:]:
                if random.random() < 1 / packet:
                    packets.append([card])
                else:
                    packets[-1].append(card)
            mixed = []
            for pile in reversed(packets):
                mixed += pile
            return mixed

        # ── How mixed is it?
        # count the pairs that started side by side and still are. A truly random deck has about 2
        def side_by_side(deck):
            return sum(abs(where[deck[i]] - where[deck[i + 1]]) == 1 for i in range(51))

        where = {}  # where each card started
        for place in range(52):
            where[riffled[place]] = place
            where[overhanded[place]] = place

        # ── Playing it
        self.play(FadeIn(VGroup(*riffled, *overhanded), lag_ratio=0.01), run_time=1.5)
        speed = min(1.2, 8 / shuffles)  # seconds per shuffle
        self.play(Write(Text(f"{shuffles} × riffle", font_size=34).move_to([-4.4, 2.7, 0])))
        score = Text("51 pairs still side by side", font_size=28, color=GRAY).move_to([2.6, 2.7, 0])
        self.add(score)
        for turn in range(shuffles):
            riffled = riffle(riffled)
            self.play(*[card.animate.move_to(spot(place, 1.3)) for place, card in enumerate(riffled)],
                      Transform(score, Text(f"{side_by_side(riffled)} pairs still side by side", font_size=28, color=GRAY).move_to([2.6, 2.7, 0])), run_time=speed)
        self.wait(1)
        self.play(Write(Text(f"{shuffles} × overhand", font_size=34).move_to([-4.4, -0.8, 0])))
        score = Text("51 pairs still side by side", font_size=28, color=GRAY).move_to([2.6, -0.8, 0])
        self.add(score)
        for turn in range(shuffles):
            overhanded = overhand(overhanded)
            self.play(*[card.animate.move_to(spot(place, -2.3)) for place, card in enumerate(overhanded)],
                      Transform(score, Text(f"{side_by_side(overhanded)} pairs still side by side", font_size=28, color=GRAY).move_to([2.6, -0.8, 0])), run_time=speed)
        self.play(Write(Text("a fair mix leaves about 2", font_size=28, color=TEAL).move_to([0, -3.5, 0])))
        self.wait(1)
        self.play(Write(Text("overhands: thousands to really mix", font_size=34, color=YELLOW).move_to([0, 3.5, 0])))
        self.wait(2)
