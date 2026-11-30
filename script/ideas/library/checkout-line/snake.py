from manim import *
import math, random


class TheOtherLine(Scene):
    def construct(self):
        lanes = 3  # how many lanes are open at your store
        busy = 90  # percent of the time each till is busy
        till_minutes = 2  # how long one shopper takes at the till, on average

        # ── The shoppers
        # Both stores get the exact same shoppers: same arrival times, same baskets.
        random.seed(12)
        shoppers = 60 * lanes
        arrive, basket, pick = [], [], []
        clock = 0
        for shopper in range(shoppers):
            clock += random.expovariate(busy / 100 * lanes / till_minutes)
            arrive.append(clock)
            basket.append(random.expovariate(1 / till_minutes))
            pick.append(random.randrange(lanes))  # the lane they'd walk up to

        # ── Store one: a line at every till
        # Each shopper joins the lane they picked and waits for that till only.
        free_at = [0] * lanes
        start_own = []
        for shopper in range(shoppers):
            till = pick[shopper]
            start = max(arrive[shopper], free_at[till])
            start_own.append(start)
            free_at[till] = start + basket[shopper]

        # ── Store two: one snake line
        # The front of the snake goes to whichever till frees up first.
        free_at = [0] * lanes
        start_snake = []
        for shopper in range(shoppers):
            till = free_at.index(min(free_at))
            start = max(arrive[shopper], free_at[till])
            start_snake.append(start)
            free_at[till] = start + basket[shopper]

        wait_own = sum(start_own[s] - arrive[s] for s in range(shoppers)) / shoppers
        wait_snake = sum(start_snake[s] - arrive[s] for s in range(shoppers)) / shoppers

        # ── Who's waiting at a moment
        def waiting(starts, t):  # how many are in each lane's line at time t
            count = [0] * lanes
            for s in range(shoppers):
                if arrive[s] <= t < starts[s]:
                    count[pick[s]] += 1
            return count

        # ── Drawing the two stores
        gap = min(0.9, 5.6 / lanes)  # room for each till
        size = gap * 0.65
        floor = -2.3

        def tills(middle):
            row = VGroup(*[Square(side_length=size, color=TEAL, fill_opacity=0.5) for till in range(lanes)])
            return row.arrange(RIGHT, buff=gap - size).move_to([middle, floor, 0])

        left_tills, right_tills = tills(-3.5), tills(3.5)
        rows = 12  # how tall a line can get on screen

        # one dot for every spot a shopper could stand in; a dot lights up when someone's there
        left_spots = VGroup()
        for till in range(lanes):
            for spot in range(rows):
                where = left_tills[till].get_center() + UP * (size / 2 + 0.25 + spot * 0.33)
                left_spots.add(Dot(where, radius=min(0.12, size * 0.4), color=RED, fill_opacity=0))

        right_spots = VGroup()
        width = right_tills.width
        across = max(2, int(width / 0.33) + 1)
        for spot in range(across * rows):
            row, col = spot // across, spot % across
            if row % 2:
                col = across - 1 - col  # the snake turns back at each end
            x = right_tills.get_left()[0] + width * col / (across - 1)
            right_spots.add(Dot([x, floor + size / 2 + 0.25 + row * 0.33, 0], radius=0.12, color=GREEN, fill_opacity=0))

        shown = {}  # what's lit now, so we only repaint when a line changes

        def lines_store(spots):
            line = waiting(start_own, now.get_value())
            if shown.get("left") != line:
                shown["left"] = line
                for till in range(lanes):
                    for spot in range(rows):
                        spots[till * rows + spot].set_fill(opacity=1 if spot < line[till] else 0)

        def snake_store(spots):
            total = sum(waiting(start_snake, now.get_value()))
            if shown.get("right") != total:
                shown["right"] = total
                for spot in range(len(spots)):
                    spots[spot].set_fill(opacity=1 if spot < total else 0)

        now = ValueTracker(0)
        end = arrive[-1]

        # ── Playing it
        self.play(Write(Text("a line at every till", font_size=32).move_to([-3.5, 3.2, 0])),
                  Write(Text("one snake line", font_size=32).move_to([3.5, 3.2, 0])))
        self.play(FadeIn(left_tills), FadeIn(right_tills))
        self.play(Write(Text("same shoppers, same tills", font_size=28, color=GRAY).move_to([0, 2.5, 0])))
        left_spots.add_updater(lines_store)
        right_spots.add_updater(snake_store)
        self.add(left_spots, right_spots)
        self.play(now.animate.set_value(end), run_time=10, rate_func=linear)
        left_spots.clear_updaters()
        right_spots.clear_updaters()
        self.play(Write(Text(f"average wait {wait_own:.1f} min", font_size=32, color=RED).move_to([-3.5, -3.2, 0])))
        self.play(Write(Text(f"average wait {wait_snake:.1f} min", font_size=32, color=GREEN).move_to([3.5, -3.2, 0])))
        self.play(Write(Text("not just fairer: shorter", font_size=36, color=YELLOW).move_to([3.5, 1.2, 0])))
        self.wait(2)
