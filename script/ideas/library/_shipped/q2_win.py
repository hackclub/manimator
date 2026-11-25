from manim import *
import math, random


class FiveInARow(Scene):
    # I lost five in a row. Am I bad or unlucky?
    # What if you count winning streaks?
    # Scene two: let a fair coin play your night a thousand times and count the six-win streaks.
    def construct(self):
        games = 20
        win_chance = 50  # percent: every game a coin flip

        # ── The title card
        title = Text("Five in a Row", font_size=48)
        if title.width > 12:
            title.scale_to_fit_width(12)
        self.play(Write(title))
        self.wait()
        self.play(FadeOut(title))

        # ── Rolling the games
        random.seed(91)
        lost = [random.random() >= win_chance / 100 for game in range(games)]

        # the longest run of wins, and where it starts
        best, start, run = 0, 0, 0
        for game in range(games):
            run = run + 1 if not lost[game] else 0
            if run > best:
                best, start = run, game - run + 1

        # ── The cards
        cards = VGroup()
        for game in range(games):
            square = Square(side_length=0.5, stroke_width=0, fill_color=RED if lost[game] else GREEN, fill_opacity=0.45)
            letter = Text("L" if lost[game] else "W", font_size=19, color=BLACK)
            cards.add(VGroup(square, letter))
        cards.arrange_in_grid(cols=10, buff=0.12).to_edge(LEFT).to_edge(UP, buff=1.2)

        # ── Playing it
        self.play(Write(Text(f"{games} games tonight", font_size=40).move_to([3.7, 2, 0])))
        self.play(Write(Text("every one a coin flip", font_size=29, color=GRAY).move_to([3.7, 1.1, 0])))
        self.play(FadeIn(cards, lag_ratio=0.1), run_time=3)
        streak = cards[start:start + best]
        self.play(*[card[0].animate.set_fill(opacity=1).set_stroke(WHITE, 3) for card in streak])
        self.play(Write(Text(f"best winning streak: {best}", font_size=33, color=GREEN).move_to([3.7, 0, 0])))
        self.play(Write(Text("got better, or got lucky?", font_size=33, color=YELLOW).move_to([3.7, -1.3, 0])))
        self.wait(2)
