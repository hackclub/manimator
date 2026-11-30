from manim import *
import math, random
from itertools import product


class GuessMyPin(Scene):
    def construct(self):
        digits = 4  # how many digits your PIN has
        smudges = digits - 1  # keys with a smudge: one digit got used twice

        # ── The smudges
        random.seed(8)
        smudged = sorted(random.sample(range(10), smudges))

        # ── The keypad
        keys = VGroup()
        spot = {}
        for number in [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]:
            row, col = (3, 1) if number == 0 else ((number - 1) // 3, (number - 1) % 3)
            spot[number] = [-4.6 + col * 1.2, 1.9 - row * 1.2, 0]
            keys.add(VGroup(Circle(radius=0.46, color=GRAY, stroke_width=2).move_to(spot[number]),
                            Text(str(number), font_size=34).move_to(spot[number])))
        marks = VGroup(*[Circle(radius=0.36, stroke_width=0, fill_color=YELLOW, fill_opacity=0.35).move_to(spot[number]).shift([0.08, -0.1, 0]) for number in smudged])

        # ── The PINs to try
        # every PIN made only of smudged digits that uses each of them at least once
        pins = [pin for pin in product(smudged, repeat=digits) if len(set(pin)) == smudges]
        # if every digit were different, it'd just be the orders: digits × (digits - 1) × ... × 1
        all_different = math.factorial(digits)
        tries = ValueTracker(1)

        def guess():
            pin = pins[int(tries.get_value()) - 1]
            return "".join(str(number) for number in pin)

        slots = always_redraw(lambda: Text(" ".join(guess()), font_size=40).move_to([3.2, 1.2, 0]))
        counter = always_redraw(lambda: Text(f"try {int(tries.get_value())}", font_size=30, color=GRAY).move_to([3.2, 0.4, 0]))

        # ── Playing it
        self.play(FadeIn(keys, lag_ratio=0.05))
        self.play(Write(Text(f"a {digits}-digit PIN", font_size=36).move_to([3.2, 2.9, 0])))
        self.play(FadeIn(marks, lag_ratio=0.3), run_time=2)
        self.play(Write(Text(f"only {smudges} smudges, so a digit repeats", font_size=28, color=YELLOW).move_to([3.2, 2.2, 0])))
        self.add(slots, counter)
        self.play(tries.animate.set_value(len(pins)), run_time=6, rate_func=linear)
        self.play(Write(Text(f"{digits} smudges: {all_different:,} tries", font_size=32, color=GRAY).move_to([3.2, -0.8, 0])))
        self.play(Write(Text(f"{smudges} smudges: {len(pins):,} tries", font_size=36, color=YELLOW).move_to([3.2, -1.7, 0])))
        verdict = "fewer smudges, more tries" if len(pins) > all_different else "fewer smudges, fewer tries"
        self.play(Write(Text(verdict, font_size=32, color=TEAL).move_to([3.2, -2.8, 0])))
        self.wait(2)
