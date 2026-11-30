from manim import *
import math, random


class ButterSideDown(Scene):
    def construct(self):
        giant = 10  # times bigger than you
        table_height = 75  # cm, the table you eat at
        spin = 1.1  # turns a second the edge gives your toast as it tips
        tip = 55  # degrees it tips before it slides off

        # ── Two kitchens, drawn the same size
        floor = -3.3
        scale = 4.4 / max(table_height, 120)  # screen units per cm, so any table fits
        top = floor + table_height * scale
        self.add(Line([-6.8, floor, 0], [6.8, floor, 0], color=DARK_GRAY))

        def kitchen(edge, label):
            table = VGroup(
                Line(edge + LEFT * 3, edge, color=LIGHT_BROWN, stroke_width=8),
                Line([edge[0] - 2.7, top, 0], [edge[0] - 2.7, floor, 0], color=LIGHT_BROWN, stroke_width=6),
                Line([edge[0] - 0.3, top, 0], [edge[0] - 0.3, floor, 0], color=LIGHT_BROWN, stroke_width=6),
            )
            self.play(Create(table), Write(Text(label, font_size=30).move_to([edge[0] - 1.2, 3.4, 0])))

        yours = np.array([-3.4, top, 0])
        theirs = np.array([3.6, top, 0])
        kitchen(yours, "you")
        kitchen(theirs, f"a giant, {giant}× you")

        # ── The toast
        # drawn flat at the origin, butter on top; place() turns it and puts it anywhere
        bread = RoundedRectangle(width=0.7, height=0.14, corner_radius=0.06, color=LIGHT_BROWN, fill_opacity=1)
        butter = Rectangle(width=0.56, height=0.05, color=YELLOW, fill_opacity=1).next_to(bread, UP, buff=0)
        flat = VGroup(bread, butter)

        def place(center, angle):
            # angle in degrees, turning clockwise like toast tipping off a right-hand edge
            return flat.copy().rotate(-angle * DEGREES).move_to(center)

        def resting_on_edge(edge, angle):
            # the toast's middle sits just past the edge, lifted half its thickness off it
            a = -angle * DEGREES
            out = np.array([math.cos(a), math.sin(a), 0])
            up = np.array([-math.sin(a), math.cos(a), 0])
            return edge + 0.1 * out + 0.1 * up

        # ── The math
        # everything is giant times bigger: a taller table, so a longer fall...
        your_fall = math.sqrt(2 * table_height / 100 / 9.81)  # seconds to hit the floor
        giant_fall = math.sqrt(2 * giant * table_height / 100 / 9.81)
        # ...but a bigger slice tips over the edge slower, so it spins slower too
        giant_spin = spin / math.sqrt(giant)

        # ── Playing it
        def drop(edge, spin, fall_time):
            turned = tip + 360 * spin * fall_time  # degrees by the time it lands
            butter_down = 90 < turned % 360 < 270
            toast = place(resting_on_edge(edge, 0), 0)
            self.play(FadeIn(toast))

            def tipping(m, t):
                m.become(place(resting_on_edge(edge, tip * t), tip * t))

            self.play(UpdateFromAlphaFunc(toast, tipping), run_time=1, rate_func=rush_into)
            start = resting_on_edge(edge, tip)
            land = np.array([edge[0] + 1.2, floor + 0.15, 0])

            def falling_at(t):
                # it drops faster and faster, but keeps spinning at the same speed
                center = start + (land - start) * np.array([t, t * t, 0])
                return place(center, tip + (turned - tip) * t)

            def falling(m, t):
                m.become(falling_at(t))

            # slow motion, 4 times, and the giant's fall really does take longer
            self.play(UpdateFromAlphaFunc(toast, falling), run_time=min(4 * fall_time, 7), rate_func=linear)
            ghosts = VGroup(*[falling_at(i / 6).set_opacity(0.25) for i in range(1, 6)])
            self.play(FadeIn(ghosts))
            settle = 180 if butter_down else 360 * round(turned / 360)
            self.play(toast.animate.become(place(land, settle)), run_time=0.4)
            self.play(Write(Text(f"{fall_time:.1f} s, {turned:.0f}°", font_size=30).move_to([edge[0] - 1.2, 2.7, 0])))
            return butter_down

        drop(yours, spin, your_fall)
        butter_down = drop(theirs, giant_spin, giant_fall)
        word = Text("same turn: butter-down" if butter_down else "same turn: butter-up!", font_size=36, color=RED if butter_down else GREEN)
        self.play(Write(word.move_to([0, 1.9, 0])))
        self.wait(2)
