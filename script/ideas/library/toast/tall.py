from manim import *
import math, random


class ButterSideDown(Scene):
    def construct(self):
        table_height = 300  # cm, the table you eat at
        spin = 1.1  # turns a second the edge gives it as it tips
        tip = 55  # degrees it tips before it slides off

        # ── The kitchen
        floor = -3.3
        scale = 5.6 / max(table_height, 180)  # screen units per cm, so any table fits
        top = floor + table_height * scale
        edge = np.array([-1.5, top, 0])
        self.add(Line([-6.8, floor, 0], [6.8, floor, 0], color=DARK_GRAY))
        table = VGroup(
            Line([-5.5, top, 0], edge, color=LIGHT_BROWN, stroke_width=8),
            Line([-5.2, top, 0], [-5.2, floor, 0], color=LIGHT_BROWN, stroke_width=6),
            Line([-1.8, top, 0], [-1.8, floor, 0], color=LIGHT_BROWN, stroke_width=6),
        )
        # you, 165 cm tall, for scale
        you_top = floor + 165 * scale
        you = VGroup(
            Line([-6.2, floor, 0], [-6.2, you_top - 0.5, 0], color=GRAY, stroke_width=5),
            Circle(radius=0.22, color=GRAY).move_to([-6.2, you_top - 0.25, 0]),
        )
        you.add(Text("you", font_size=28, color=GRAY).next_to(you, UP, buff=0.15))
        self.play(FadeIn(you), Create(table))
        self.play(Write(Text(f"a {table_height / 100:.1f} m table", font_size=34).move_to([2.5, 3.4, 0])))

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
            return edge + 0.1 * out + 0.11 * up

        # ── The math
        fall_time = math.sqrt(2 * table_height / 100 / 9.81)  # seconds to hit the floor
        turned = tip + 360 * spin * fall_time  # degrees by the time it lands
        butter_down = 90 < turned % 360 < 270

        # ── Playing it
        toast = place(edge + np.array([-2.5, 0.11, 0]), 0)
        self.play(FadeIn(toast))
        self.play(toast.animate.move_to(resting_on_edge(0)), run_time=1.2)

        def tipping(m, t):
            m.become(place(resting_on_edge(tip * t), tip * t))

        self.play(UpdateFromAlphaFunc(toast, tipping), run_time=1, rate_func=rush_into)

        start = resting_on_edge(tip)
        land = np.array([edge[0] + 1.5, floor + 0.2, 0])

        def falling_at(t):
            # it drops faster and faster, but keeps spinning at the same speed
            center = start + (land - start) * np.array([t, t * t, 0])
            return place(center, tip + (turned - tip) * t)

        def falling(m, t):
            m.become(falling_at(t))

        self.play(UpdateFromAlphaFunc(toast, falling), run_time=4 * fall_time, rate_func=linear)

        # a strobe photo of the fall: same gap in time between each copy
        ghosts = VGroup(*[falling_at(i / 6).set_opacity(0.25) for i in range(1, 6)])
        self.play(FadeIn(ghosts))
        self.play(Write(Text(f"it turned {turned:.0f}°", font_size=32).move_to([2.5, 2.6, 0])))

        # it slaps flat onto whichever side is nearer the floor
        settle = 180 if butter_down else 360 * round(turned / 360)
        self.play(toast.animate.become(place(land, settle)), run_time=0.4)
        word = Text("butter-down" if butter_down else "butter-up!", font_size=40, color=RED if butter_down else GREEN)
        self.play(Write(word.move_to([2.5, 1.8, 0])))
        self.wait(2)
