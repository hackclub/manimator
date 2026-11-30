from manim import *
import math, random


class TheOtherLine(Scene):
    def construct(self):
        road_lanes = 3  # lanes on the busiest road near you
        slowest = 40  # km/h
        fastest = 100  # km/h

        # ── The lanes
        # Every lane lets the same number of cars past per minute. A slow lane only manages
        # that by packing its cars closer together.
        speeds = [fastest - (fastest - slowest) * lane / (road_lanes - 1) for lane in range(road_lanes)]
        spacing = [speed / fastest * 1.5 for speed in speeds]  # gap between cars, nose to nose

        # ── The road
        left, right = -6.4, 3.2
        length = right - left
        gap = min(0.7, 4.2 / road_lanes)  # room for each lane
        top = 0.3 + gap * (road_lanes - 1) / 2
        car_width = min(0.42, 0.75 * min(spacing))  # shorter cars if a lane gets really packed
        random.seed(4)
        cars, lines = VGroup(), VGroup()
        car_lane, car_start = [], []
        for lane in range(road_lanes):
            y = top - lane * gap
            lines.add(DashedLine([left, y - gap / 2, 0], [right, y - gap / 2, 0], color=DARK_GRAY, stroke_width=2))
            offset = random.random() * spacing[lane]
            for k in range(int(length / spacing[lane])):
                car = RoundedRectangle(width=car_width, height=gap * 0.5, corner_radius=min(0.06, car_width / 3), color=TEAL, fill_opacity=0.8, stroke_width=0)
                cars.add(car.move_to([left + offset + k * spacing[lane], y, 0]))
                car_lane.append(lane)
                car_start.append(offset + k * spacing[lane])
        lines.add(DashedLine([left, top + gap / 2, 0], [right, top + gap / 2, 0], color=DARK_GRAY, stroke_width=2))
        count = [car_lane.count(lane) for lane in range(road_lanes)]

        # ── Driving
        clock = ValueTracker(0)

        def drive(group):  # each car moves at its lane's speed and wraps round at the end
            for car, lane, start in zip(group, car_lane, car_start):
                along = (start + clock.get_value() * speeds[lane] / fastest) % (count[lane] * spacing[lane])
                car.move_to([left + car_width / 2 + along * (length - car_width) / (count[lane] * spacing[lane]), top - lane * gap, 0])
        cars.add_updater(drive)

        # ── Playing it
        self.play(Write(Text("same cars per minute in every lane", font_size=30, color=GRAY).move_to([0, 3.3, 0])))
        self.play(Create(lines))
        self.add(cars)
        self.play(clock.animate.set_value(8), run_time=6, rate_func=linear)
        cars.clear_updaters()
        self.play(Write(Text("freeze! count the drivers", font_size=32).move_to([0, -2.8, 0])))
        labels = VGroup()
        for lane in range(road_lanes):
            colour = GREEN if lane == 0 else RED
            labels.add(Text(f"{count[lane]} cars", font_size=28, color=colour).move_to([5, top - lane * gap, 0]))
        self.play(*[car.animate.set_fill(GREEN if lane == 0 else RED) for car, lane in zip(cars, car_lane)])
        self.play(Write(labels), run_time=2)
        stuck = sum(count) - count[0]
        self.play(Write(Text(f"{stuck} of {sum(count)} drivers have a faster lane beside them", font_size=32, color=YELLOW).move_to([0, -3.4, 0])))
        self.wait(2)
