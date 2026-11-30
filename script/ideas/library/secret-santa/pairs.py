from manim import *
import math, random


class SecretSantaChaos(Scene):
    def construct(self):
        friends = 8  # how many of you are in it
        draws = 1000  # how many fair draws to try

        # ── The hat
        random.seed(5)

        def fair_draw():  # redraw until nobody has their own name
            while True:
                names = list(range(friends))
                random.shuffle(names)
                if all(names[person] != person for person in range(friends)):
                    return names

        def has_a_swap(names):  # you give to them and they give to you
            return any(names[names[person]] == person for person in range(friends))

        all_draws = [fair_draw() for draw in range(draws)]
        # show one with a swap in it, if there is one
        shown = next((names for names in all_draws if has_a_swap(names)), all_draws[0])

        # ── The friends
        center, radius = LEFT * 3.6, 2.7
        spots = [center + radius * np.array([math.cos(TAU * i / friends + PI / 2), math.sin(TAU * i / friends + PI / 2), 0]) for i in range(friends)]
        dots = VGroup(*[Dot(spot, radius=0.16 if friends <= 20 else 0.09, color=WHITE) for spot in spots])

        # ── Who gives to who
        gap = 0.25 if friends <= 20 else 0.12
        arrows = VGroup()
        for giver in range(friends):
            getter = shown[giver]
            if shown[getter] == giver:  # a swap: one yellow two-way arrow
                if giver < getter:
                    arrows.add(DoubleArrow(spots[giver], spots[getter], buff=gap, stroke_width=4, tip_length=0.2, color=YELLOW))
            else:
                arrows.add(Arrow(spots[giver], spots[getter], buff=gap, stroke_width=3, tip_length=0.2, color=BLUE))

        # ── The first 100 draws
        squares = VGroup(*[Square(side_length=0.3, stroke_width=0, fill_color=DARK_GRAY, fill_opacity=1) for draw in range(100)])
        squares.arrange_in_grid(rows=10, cols=10, buff=0.08).move_to([3.6, -0.6, 0])
        swaps = sum(has_a_swap(names) for names in all_draws)

        # ── Playing it
        self.play(FadeIn(dots, lag_ratio=0.05))
        self.play(Write(Text(f"{friends} friends, one fair draw", font_size=31).move_to([3.6, 3.2, 0])))
        self.play(LaggedStart(*[GrowArrow(arrow) for arrow in arrows], lag_ratio=0.3), run_time=4)
        if has_a_swap(shown):
            self.play(Write(Text("yellow: a secret swap", font_size=28, color=YELLOW).move_to([3.6, 2.4, 0])))
        self.wait()
        self.play(FadeIn(squares, lag_ratio=0.01))
        # yellow: that draw had two people giving to each other
        self.play(*[square.animate.set_fill(YELLOW if has_a_swap(all_draws[draw]) else BLUE, 1) for draw, square in enumerate(squares)], run_time=2)
        self.play(Write(Text(f"a swap in {round(100 * swaps / draws)}% of draws", font_size=31, color=YELLOW).move_to([3.6, -3.4, 0])))
        self.wait(2)
