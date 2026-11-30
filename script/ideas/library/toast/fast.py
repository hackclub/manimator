from manim import *
import math, random


class ButterSideDown(Scene):
    def construct(self):
        speed = 2  # metres a second you knock it
        table_height = 75  # cm, the table you eat at

        # ── The kitchen
        floor = -3.3
        scale = 5.6 / max(table_height, 120)  # screen units per cm, so any table fits
        top = floor + table_height * scale
        edge = np.array([-3.2, top, 0])
        self.add(Line([-6.8, floor, 0], [6.8, floor, 0], color=DARK_GRAY))
        table = VGroup(
            Line([-6.5, top, 0], edge, color=LIGHT_BROWN, stroke_width=8),
            Line([-6.2, top, 0], [-6.2, floor, 0], color=LIGHT_BROWN, stroke_width=6),
            Line([-3.5, top, 0], [-3.5, floor, 0], color=LIGHT_BROWN, stroke_width=6),
        )
        self.play(Create(table))

        # ── The toast
        # drawn flat at the origin, butter on top; place() turns it and puts it anywhere
        bread = RoundedRectangle(width=0.7, height=0.14, corner_radius=0.06, color=LIGHT_BROWN, fill_opacity=1)
        butter = Rectangle(width=0.56, height=0.05, color=YELLOW, fill_opacity=1).next_to(bread, UP, buff=0)
        flat = VGroup(bread, butter)

        def place(center, angle):
            # angle in degrees, turning clockwise like toast tipping off a right-hand edge
            return flat.copy().rotate(-angle * DEGREES).move_to(center)

        def resting_on_edge(angle):
            # the toast's middle sits just past the edge, lifted half its thickness off it
            a = -angle * DEGREES
            out = np.array([math.cos(a), math.sin(a), 0])
            up = np.array([-math.sin(a), math.cos(a), 0])
            return edge + 0.1 * out + 0.1 * up

        # ── The math
        fall_time = math.sqrt(2 * table_height / 100 / 9.81)  # seconds to hit the floor

        def landing(tip, spin):
            turned = tip + 360 * spin * fall_time  # degrees by the time it lands
            return turned, 90 < turned % 360 < 270

        # a nudge: it tips a long way and the edge spins it up
        nudge_tip, nudge_spin = 55, 1.1  # degrees, turns a second
        # a knock: it's gone before the edge can do much, so the faster, the less spin
        knock_tip, knock_spin = 5, 0.6 / speed

        # ── Playing it
        def drop(tip, spin, drift, slide_time, label):
            turned, butter_down = landing(tip, spin)
            title = Text(label, font_size=34).move_to([1.5, 3.4, 0])
            self.play(Write(title))
            toast = place(edge + np.array([-2.2, 0.1, 0]), 0)
            self.play(FadeIn(toast))
            self.play(toast.animate.move_to(resting_on_edge(0)), run_time=slide_time, rate_func=rush_into)

            def tipping(m, t):
                m.become(place(resting_on_edge(tip * t), tip * t))

            self.play(UpdateFromAlphaFunc(toast, tipping), run_time=tip / 55, rate_func=rush_into)
            start = resting_on_edge(tip)
            land = np.array([edge[0] + 0.4 + min(drift, 6), floor + 0.15, 0])

            def falling_at(t):
                # it drops faster and faster, but keeps spinning at the same speed
                center = start + (land - start) * np.array([t, t * t, 0])
                return place(center, tip + (turned - tip) * t)

            def falling(m, t):
                m.become(falling_at(t))

            self.play(UpdateFromAlphaFunc(toast, falling), run_time=4 * fall_time, rate_func=linear)
            ghosts = VGroup(*[falling_at(i / 6).set_opacity(0.25) for i in range(1, 6)])
            self.play(FadeIn(ghosts))
            # it slaps flat onto whichever side is nearer the floor
            settle = 180 if butter_down else 360 * round(turned / 360)
            self.play(toast.animate.become(place(land, settle)), run_time=0.4)
            word = Text("butter-down" if butter_down else "butter-up!", font_size=36, color=RED if butter_down else GREEN)
            self.play(Write(word.next_to(title, DOWN)))
            self.wait()
            return VGroup(title, toast, ghosts, word)

        nudged = drop(nudge_tip, nudge_spin, 0.1 * fall_time * 100 * scale, 1.2, "a gentle nudge")
        self.play(FadeOut(nudged))
        drop(knock_tip, knock_spin, speed * fall_time * 100 * scale, 0.3, f"a knock at {speed} m/s")
        self.wait(2)
