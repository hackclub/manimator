from manim import *
import math, random


class WhereSMyDrop(Scene):
    # Why haven't I got the rare drop yet?
    # What if it's double-drop weekend?
    # Scene two: run the normal rate and the doubled one side by side and count the grey squares.
    def construct(self):
        drop_rate = 1 / 20

        # ── The title card
        title = Text("Where's My Drop", font_size=48)
        if title.width > 12:
            title.scale_to_fit_width(12)
        self.play(Write(title))
        self.wait()
        self.play(FadeOut(title))

        # ── Rolling the drops
        drop_rate = min(drop_rate * 2, 0.99)  # double-drop weekend
        random.seed(7)

        def tries_needed():  # how many tries one player takes to get it
            return math.ceil(math.log(1 - random.random() * 0.999) / math.log(1 - drop_rate))

        need = [tries_needed() for player in range(100)]
        # ── The 100 players
        players = VGroup(*[Square(side_length=0.44, stroke_width=0, fill_color=DARK_GRAY, fill_opacity=1) for player in range(100)])
        players.arrange_in_grid(rows=10, cols=10, buff=0.12).move_to([-3.65, -0.25, 0])
        tries = ValueTracker(0)

        def light(grid):
            for player, square in enumerate(grid):
                square.set_fill(YELLOW if need[player] <= tries.get_value() else DARK_GRAY, 1)
        players.add_updater(light)

        # ── The labels
        label = Text("100 players, same boss", font_size=28, color=GRAY).next_to(players, UP)
        odds = Text(f"a 1 in {round(1 / drop_rate)} drop", font_size=40).move_to([3.6, 2.4, 0])
        rule = Text(f"double-drop weekend: 1 in {round(1 / drop_rate)}", font_size=27, color=TEAL)
        rule.move_to([3.6, 1.6, 0])
        counter = always_redraw(lambda: Text(f"try {int(tries.get_value())}", font_size=33, color=GRAY).move_to([3.6, 0.7, 0]))
        have = always_redraw(lambda: Text(f"{sum(n <= tries.get_value() for n in need)} of them have it", font_size=33, color=YELLOW).move_to([3.6, -0.1, 0]))

        # ── Playing it
        self.play(FadeIn(players, lag_ratio=0.01), Write(label))
        self.play(Write(odds), Write(rule))
        self.add(counter, have)
        self.play(tries.animate.set_value(100), run_time=7, rate_func=linear)
        late = sum(n > 100 for n in need)
        self.play(Write(Text(f"after 100 tries, {late} still had nothing", font_size=31, color=RED).move_to([3.6, -1.4, 0])))
        self.wait(2)
