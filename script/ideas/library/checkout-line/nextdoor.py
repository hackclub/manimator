from manim import *
import math, random


class TheOtherLine(Scene):
    def construct(self):
        lanes = 3  # how many lanes are open at your store
        trips = 30  # shopping trips

        # ── The trips
        # Every line is just as likely to be the quick one: each gets a random time to get through.
        random.seed(24)
        trip_times = [[random.random() for lane in range(lanes)] for trip in range(trips)]
        # lane 0 is yours, lane 1 is the one right next to it
        beaten_by_any = [min(times[1:]) < times[0] for times in trip_times]
        beaten_by_next_door = [times[1] < times[0] for times in trip_times]

        # ── One trip, as a race
        gap = min(0.6, 3.6 / lanes)  # room for each lane
        track = 5
        start_x, top = -6.3, 2.2
        first = trip_times[0]
        runners, tracks = VGroup(), VGroup()
        for lane in range(lanes):
            y = top - lane * gap
            colour = YELLOW if lane == 0 else TEAL if lane == 1 else GRAY
            tracks.add(Line([start_x, y, 0], [start_x + track, y, 0], color=DARK_GRAY, stroke_width=2))
            runners.add(Dot([start_x, y, 0], radius=min(0.14, gap * 0.35), color=colour))
        race = ValueTracker(0)

        def run(dots):  # the shorter a line's time, the faster its dot gets to the till
            for lane, dot in enumerate(dots):
                done = min(1, race.get_value() / first[lane])
                dot.move_to([start_x + track * done, top - lane * gap, 0])
        runners.add_updater(run)

        # ── The tally: one square per trip, red when you lost
        def tally(beaten, middle):
            squares = VGroup(*[Square(side_length=0.34, stroke_width=0, fill_color=RED if lost else DARK_GRAY, fill_opacity=1) for lost in beaten])
            return squares.arrange_in_grid(cols=10, buff=0.1).move_to([3.4, middle, 0])

        any_row = tally(beaten_by_any, 2.0)
        next_row = tally(beaten_by_next_door, -1.1)

        # ── Playing it
        self.play(Write(Text("yours", font_size=28, color=YELLOW).move_to([-5.2, 3.3, 0])),
                  Write(Text("next door", font_size=28, color=TEAL).move_to([-3.3, 3.3, 0])))
        self.play(Create(tracks), FadeIn(runners))
        self.play(race.animate.set_value(1), run_time=3, rate_func=linear)
        runners.clear_updaters()
        winner = first.index(min(first))
        self.play(Indicate(runners[winner], scale_factor=2))
        self.play(Write(Text(f"now shop {trips} times", font_size=32).move_to([-3.8, -2.4, 0])))
        self.play(Write(Text("some line beat yours", font_size=28).move_to([3.4, 3.3, 0])))
        self.play(FadeIn(any_row, lag_ratio=0.1), run_time=2)
        self.play(Write(Text(f"{sum(beaten_by_any)} of {trips}", font_size=34, color=RED).move_to([3.4, 0.75, 0])))
        self.play(Write(Text("the one next door beat yours", font_size=28, color=TEAL).move_to([3.4, 0.2, 0])))
        self.play(FadeIn(next_row, lag_ratio=0.1), run_time=2)
        self.play(Write(Text(f"{sum(beaten_by_next_door)} of {trips}", font_size=34, color=RED).move_to([3.4, -2.35, 0])))
        self.play(Write(Text("next door only wins about half the time", font_size=32, color=YELLOW).move_to([0, -3.3, 0])))
        self.wait(2)
