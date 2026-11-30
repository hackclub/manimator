from manim import *
import math, random


class SecretSantaChaos(Scene):
    def construct(self):
        friends = 8  # how many of you are in it
        draws = 1000  # how many fair draws to try

        # ── The hat
        random.seed(4)

        def fair_draw():  # redraw until nobody has their own name
            while True:
                names = list(range(friends))
                random.shuffle(names)
                if all(names[person] != person for person in range(friends)):
                    return names

        def loop_from(names, start):  # follow the gifts until they come back to the start
            loop = [start]
            while names[loop[-1]] != start:
                loop.append(names[loop[-1]])
            return loop

        all_draws = [fair_draw() for draw in range(draws)]
        shown = all_draws[0]
        first_loop = loop_from(shown, 0)

        # ── The friends
        center, radius = LEFT * 3.6, 2.7
        spots = [center + radius * np.array([math.cos(TAU * i / friends + PI / 2), math.sin(TAU * i / friends + PI / 2), 0]) for i in range(friends)]
        dots = VGroup(*[Dot(spot, radius=0.16 if friends <= 20 else 0.09, color=WHITE) for spot in spots])

        # ── Following the gift
        gap = 0.25 if friends <= 20 else 0.12
        hops = VGroup(*[Arrow(spots[person], spots[shown[person]], buff=gap, stroke_width=3, tip_length=0.2, color=GREEN) for person in first_loop])
        gift = Square(side_length=0.3, stroke_width=0, fill_color=YELLOW, fill_opacity=1).move_to(spots[0])

        # ── The first 100 draws
        squares = VGroup(*[Square(side_length=0.3, stroke_width=0, fill_color=DARK_GRAY, fill_opacity=1) for draw in range(100)])
        squares.arrange_in_grid(rows=10, cols=10, buff=0.08).move_to([3.6, -0.6, 0])
        one_loop = [len(loop_from(names, 0)) == friends for names in all_draws]

        # ── Playing it
        self.play(FadeIn(dots, lag_ratio=0.05))
        self.play(Write(Text(f"{friends} friends, one fair draw", font_size=31).move_to([3.6, 3.2, 0])))
        self.play(FadeIn(gift))
        for hop in hops:
            self.play(GrowArrow(hop), gift.animate.move_to(hop.get_end()), run_time=min(0.7, 10 / friends))
        if len(first_loop) == friends:
            self.play(Write(Text("one big loop!", font_size=28, color=GREEN).move_to([3.6, 2.4, 0])))
        else:
            self.play(Write(Text(f"back home after {len(first_loop)}. {friends - len(first_loop)} left out", font_size=28, color=RED).move_to([3.6, 2.4, 0])))
        self.wait()
        self.play(FadeIn(squares, lag_ratio=0.01))
        # green: the gifts went through everyone before coming back
        self.play(*[square.animate.set_fill(GREEN if one_loop[draw] else RED, 1) for draw, square in enumerate(squares)], run_time=2)
        self.play(Write(Text(f"one big loop in {round(100 * sum(one_loop) / draws)}% of draws", font_size=31, color=GREEN).move_to([3.6, -3.4, 0])))
        self.wait(2)
