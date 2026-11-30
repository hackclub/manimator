from manim import *
import math, random
from itertools import permutations


class GuessMyPin(Scene):
    def construct(self):
        digits = 4  # how many digits your PIN has

        # ── The PIN
        random.seed(5)
        pin = random.sample(range(10), digits)  # all different digits, so each key gets one smudge
        smudged = sorted(pin)

        # ── The keypad
        keys = VGroup()
        spot = {}
        for number in [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]:
            row, col = (3, 1) if number == 0 else ((number - 1) // 3, (number - 1) % 3)
            spot[number] = [-4.6 + col * 1.2, 1.9 - row * 1.2, 0]
            keys.add(VGroup(Circle(radius=0.46, color=GRAY, stroke_width=2).move_to(spot[number]),
                            Text(str(number), font_size=34).move_to(spot[number])))
        smudges = VGroup(*[Circle(radius=0.36, stroke_width=0, fill_color=YELLOW, fill_opacity=0.35).move_to(spot[number]).shift([0.08, -0.1, 0]) for number in smudged])

        # ── The orders to try
        # every way to line up the smudged digits: digits × (digits - 1) × ... × 1
        orders = list(permutations(smudged))
        tries = ValueTracker(1)

        def guess():
            order = orders[int(tries.get_value()) - 1]
            return "".join(str(number) for number in order)

        slots = always_redraw(lambda: Text(" ".join(guess()), font_size=40).move_to([3.2, 1.2, 0]))
        counter = always_redraw(lambda: Text(f"try {int(tries.get_value())}", font_size=30, color=GRAY).move_to([3.2, 0.4, 0]))
        sum_up = " × ".join(str(n) for n in range(digits, 0, -1))

        # ── Playing it
        self.play(FadeIn(keys, lag_ratio=0.05))
        self.play(Write(Text(f"{10 ** digits:,} possible PINs", font_size=34).move_to([3.2, 2.9, 0])))
        self.play(FadeIn(smudges, lag_ratio=0.3), run_time=2)
        self.play(Write(Text(f"but the smudges show all {digits} digits", font_size=28, color=YELLOW).move_to([3.2, 2.2, 0])))
        self.add(slots, counter)
        self.play(tries.animate.set_value(len(orders)), run_time=6, rate_func=linear)
        self.play(Write(Text(f"{sum_up} = {len(orders)}", font_size=34, color=TEAL).move_to([3.2, -0.8, 0])))
        self.play(Write(Text(f"only {len(orders)} orders to try", font_size=36, color=YELLOW).move_to([3.2, -1.9, 0])))
        self.wait(2)
