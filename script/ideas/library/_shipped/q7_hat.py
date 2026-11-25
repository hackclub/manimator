from manim import *
import math, random


class RunOrWalk(Scene):
    # Do you get less wet running in the rain?
    # What if you hold a pizza box over your head?
    # Scene two: cover your head and send three runners at three speeds.
    def construct(self):
        distance = 50  # metres
        wind = 0  # out of 10

        # ── The title card
        title = Text("Run or Walk", font_size=48)
        if title.width > 12:
            title.scale_to_fit_width(12)
        self.play(Write(title))
        self.wait()
        self.play(FadeOut(title))

        # ── The rain
        trip = distance / 50  # how many bus stops long
        lean = -wind / 10 * 1.1
        random.seed(3)
        rain = VGroup(*[Line([0, 0, 0], [lean * 0.45, -0.45, 0], color=BLUE, stroke_width=2).set_opacity(0.35).move_to([random.uniform(-7.5, 7.5), random.uniform(-4, 4), 0]) for drop in range(70)])

        def fall(drops, dt):
            for drop in drops:
                drop.shift(np.array([lean, -8, 0]) * dt * 0.16)
                if drop.get_y() < -4:
                    drop.shift(UP * 8 + RIGHT * -lean * 1.3)
        rain.add_updater(fall)
        self.add(rain)
        self.play(Write(Text("holding a pizza box over your head", font_size=29).move_to([0, 3.5, 0])))

        # ── Walking and running
        # how wet you get: what lands on top of you (more, the longer you're out) plus what you walk into (the same either way)
        going = ValueTracker(0)
        for name, seconds, ground in [("walk", 5.2, 0.5), ("run", 2, -2.9)]:
            done = lambda seconds=seconds: min(1, going.get_value() / seconds)
            self.add(Line([-7, ground, 0], [7, ground, 0], color=DARK_GRAY), Text(name, font_size=31).move_to([-6.3, ground + 1.9, 0]))
            self.add(always_redraw(lambda ground=ground, done=done: VGroup(
                Rectangle(width=0.4, height=1, stroke_width=0, fill_color=WHITE, fill_opacity=1).move_to([-5.6 + 10 * done(), ground + 0.5, 0]),
                Dot([-5.6 + 10 * done(), ground + 1.25, 0], radius=0.24, color=WHITE),
                Rectangle(width=1.1, height=0.16, stroke_width=0, fill_color=YELLOW, fill_opacity=1).move_to([-5.6 + 10 * done(), ground + 1.63, 0]))))
            on_top = lambda seconds=seconds, done=done: 0  # the box catches it
            in_front = lambda done=done: round((20 + 52 * wind / 10) * done() * trip)
            self.add(always_redraw(lambda ground=ground, on_top=on_top, in_front=in_front, done=done: Text(
                f"on top {on_top()} + in front {in_front()} = {on_top() + in_front()} drops", font_size=27,
                color=YELLOW if done() >= 1 else GRAY).move_to([0.6, ground + 1.9, 0])))
        self.play(going.animate.set_value(5.2), run_time=5.2, rate_func=linear)
        self.wait(2)
