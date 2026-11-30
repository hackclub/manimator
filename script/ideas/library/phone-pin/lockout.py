from manim import *
import math, random


class GuessMyPin(Scene):
    def construct(self):
        digits = 4  # how many digits your PIN has
        tries_before_lockout = 5  # wrong tries before it makes you wait
        wait_minutes = 1  # how long each wait is

        # ── The worst case
        # you try every PIN, and yours is the very last one
        every_pin = 10 ** digits
        lockouts = (every_pin - 1) // tries_before_lockout
        hours = lockouts * wait_minutes / 60  # only the waiting: typing is fast next to it

        # ── The calendar
        # one square per day spent waiting, 14 to a row
        days = math.ceil(hours / 24)
        size = 0.42 if days <= 70 else 0.26
        calendar = VGroup(*[Square(side_length=size, stroke_color=GRAY, stroke_width=1, fill_color=TEAL, fill_opacity=0) for day in range(days)])
        calendar.arrange_in_grid(cols=min(days, 14), buff=0.08)
        if calendar.height > 3.4:
            calendar.scale_to_fit_height(3.4)
        calendar.move_to([2.6, -0.9, 0])
        spent = ValueTracker(0)  # how many PINs tried so far

        def fill(grid):
            hours_so_far = (int(spent.get_value()) // tries_before_lockout) * wait_minutes / 60
            for day, square in enumerate(grid):
                square.set_fill(TEAL, opacity=min(1, max(0, hours_so_far / 24 - day)))
        calendar.add_updater(fill)

        # ── Talking about time
        def how_long(h):
            if h < 48:
                return f"{round(h)} hours"
            return f"{round(h / 24)} days"

        guess = always_redraw(lambda: Text(" ".join(str(int(spent.get_value())).zfill(digits)), font_size=34).move_to([-4.4, 0.6, 0]))
        clock = always_redraw(lambda: Text(how_long((int(spent.get_value()) // tries_before_lockout) * wait_minutes / 60) + " of waiting", font_size=32, color=TEAL).move_to([2.6, 1.9, 0]))
        phone = RoundedRectangle(width=3.8, height=5.4, corner_radius=0.4, color=GRAY).move_to([-4.4, 0, 0])

        # ── Playing it
        self.play(Create(phone))
        self.play(Write(Text("your own phone", font_size=28, color=GRAY).next_to(phone, UP, buff=0.15)))
        self.play(Write(Text(f"locks for {wait_minutes} min every {tries_before_lockout} wrong tries", font_size=28, color=YELLOW).move_to([2.6, 3.1, 0])))
        self.play(FadeIn(calendar, lag_ratio=0.02), Write(Text("each square is a day", font_size=28, color=GRAY).move_to([2.6, 1.2, 0])))
        self.add(guess, clock)
        self.play(spent.animate.set_value(every_pin - 1), run_time=8, rate_func=linear)
        self.play(Write(Text(f"every PIN: {how_long(hours)}", font_size=36, color=YELLOW).move_to([2.6, -3.3, 0])))
        self.wait(2)
