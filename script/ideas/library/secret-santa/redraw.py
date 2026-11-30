from manim import *
import math, random


class SecretSantaChaos(Scene):
    def construct(self):
        friends = 8  # how many of you are in it
        groups = 100  # friend groups all doing it at once

        # ── The hat
        random.seed(12)

        def someone_got_themselves():  # shuffle the names and hand them out
            names = list(range(friends))
            random.shuffle(names)
            return any(names[person] == person for person in range(friends))

        def draws_needed():  # keep redrawing until nobody has their own name
            draws = 1
            while someone_got_themselves():
                draws += 1
            return draws

        need = [draws_needed() for group in range(groups)]

        # ── The groups
        squares = VGroup(*[Square(side_length=0.48, stroke_width=0, fill_color=DARK_GRAY, fill_opacity=1) for group in range(groups)])
        squares.arrange_in_grid(rows=10, cols=10, buff=0.12).move_to([-3.4, -0.3, 0])
        label = Text(f"100 groups of {friends} friends", font_size=28, color=GRAY).next_to(squares, UP)

        # ── Playing it
        self.play(FadeIn(squares, lag_ratio=0.01), Write(label))
        for draw in range(1, max(need) + 1):
            # red: someone pulled their own name, so that group draws again. green: done
            changes = [square.animate.set_fill(GREEN if need[group] == draw else RED, 1)
                       for group, square in enumerate(squares) if need[group] >= draw]
            self.play(*changes, run_time=1.5 if draw == 1 else min(0.5, 6 / max(need)))
            if draw == 1:
                stuck = sum(n > 1 for n in need)
                self.play(Write(Text(f"draw 1: {stuck} groups", font_size=34, color=RED).move_to([3.6, 2.3, 0])))
                self.play(Write(Text("had someone get themselves", font_size=28, color=RED).move_to([3.6, 1.6, 0])))
                self.wait()
        self.play(Write(Text(f"all done after {max(need)} draws", font_size=31).move_to([3.6, 0.2, 0])))
        average = sum(need) / groups
        self.play(Write(Text(f"on average: {average:.1f} draws", font_size=37, color=YELLOW).move_to([3.6, -0.8, 0])))
        self.wait(2)
