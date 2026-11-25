from manim import *
import math, random


class TheLeaningTower(Scene):
    # How far can a stack of books lean off a table?
    # What if you want the top one two whole books out?
    # Scene two: keep adding books until the top one is two lengths out, and count them.
    def construct(self):
        books = 31

        # ── The title card
        title = Text("The Leaning Tower", font_size=48)
        if title.width > 12:
            title.scale_to_fit_width(12)
        self.play(Write(title))
        self.wait()
        self.play(FadeOut(title))

        # ── The table
        length, edge, top = 2.4, -5, -2
        thick = min(0.44, 4.6 / books)
        self.add(Rectangle(width=2.1, height=1.6, stroke_width=0, fill_color=DARK_GRAY, fill_opacity=1).move_to([-6.05, top - 0.8, 0]))
        self.add(DashedLine([edge, top, 0], [edge, 3, 0], color=GRAY))
        self.add(Line([edge + 2 * length, top, 0], [edge + 2 * length, 3, 0], color=YELLOW))
        
        # ── The stack
        # each one sticks out past the one under it: half a book at the top, then a quarter, a sixth…
        stack, reach = VGroup(), 0
        for i in range(books, 0, -1):
            reach += length / (2 * i)
            book = Rectangle(width=length, height=thick, stroke_color=BLACK, stroke_width=2 if thick > 0.2 else 1,
                             fill_color=BLUE if i % 2 else TEAL, fill_opacity=1)
            stack.add(book.move_to([edge + reach - length / 2, top + (books - i + 0.5) * thick, 0]))

        # ── Playing it
        self.play(LaggedStart(*[FadeIn(book, shift=DOWN * 0.3) for book in stack], lag_ratio=0.5), run_time=min(6, 0.4 * books + 1))
        self.play(Write(Text(f"{books} books", font_size=37).move_to([3.6, 2.2, 0])))
        self.play(Write(Text(f"the top one sticks out {reach / length:.2f} of its length", font_size=27, color=GRAY).move_to([3.2, 1.2, 0])))
        if reach > length:
            self.play(Write(Text("the top one is past the table. Nothing fell.", font_size=27, color=YELLOW).move_to([3.2, 0.3, 0])))
        self.wait(2)
