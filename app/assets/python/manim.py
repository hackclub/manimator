"""
manimator's Manim-compatible core.

A small, pure-Python + numpy implementation of the parts of the Manim CE API
that matter most for authoring. Nothing here rasterizes: Scene bakes every
frame into a flat float32 buffer that the browser draws with the GPU/Canvas.

Frame buffer layout (float32), repeated per drawable item:
  [kind, src_line, n_points,
   stroke r, g, b, a, stroke_width,
   fill r, g, b, a,
   string_index, reveal, font,
   x0, y0, x1, y1, ...]
kind 0 = cubic bezier path (points come in groups of 4), kind 1 = text box
(4 corners: UL, UR, DR, DL).
"""

import copy as _copy
import difflib
import inspect
import json
import math
import sys

import numpy as np

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

# Float32 header fields emitted per drawable item (the layout at the top of this file). This is one contract with the
# browser: frames.js HEADER and its field map F must match, or every frame mis-strides silently. Scene._capture asserts
# the header it builds is this long, so adding a field here without updating the count (and frames.js) fails at bake.
HEADER = 15

ORIGIN = np.array([0.0, 0.0, 0.0])
UP = np.array([0.0, 1.0, 0.0])
DOWN = np.array([0.0, -1.0, 0.0])
RIGHT = np.array([1.0, 0.0, 0.0])
LEFT = np.array([-1.0, 0.0, 0.0])
IN = np.array([0.0, 0.0, -1.0])
OUT = np.array([0.0, 0.0, 1.0])
UL, UR, DL, DR = UP + LEFT, UP + RIGHT, DOWN + LEFT, DOWN + RIGHT
X_AXIS, Y_AXIS, Z_AXIS = RIGHT, UP, OUT

PI = math.pi
TAU = 2 * math.pi
DEGREES = TAU / 360

SMALL_BUFF = 0.1
MED_SMALL_BUFF = 0.25
MED_LARGE_BUFF = 0.5
LARGE_BUFF = 1.0
DEFAULT_MOBJECT_TO_EDGE_BUFFER = MED_LARGE_BUFF
DEFAULT_MOBJECT_TO_MOBJECT_BUFFER = MED_SMALL_BUFF
DEFAULT_STROKE_WIDTH = 4
DEFAULT_FONT_SIZE = 48

FRAME_HEIGHT = 8.0
FRAME_WIDTH = FRAME_HEIGHT * 16 / 9
FRAME_X_RADIUS = FRAME_WIDTH / 2
FRAME_Y_RADIUS = FRAME_HEIGHT / 2

WHITE = "#FFFFFF"
# The literal white, kept aside so a style remapping WHITE to its ink never hides a plain shape meant to be the ink.
_ORIG_WHITE = "#FFFFFF"
# Text's weight= and slant=, as manim names them (accepted; the preview draws one weight)
THIN, ULTRALIGHT, LIGHT, BOOK, NORMAL, MEDIUM = "THIN", "ULTRALIGHT", "LIGHT", "BOOK", "NORMAL", "MEDIUM"
SEMIBOLD, BOLD, ULTRABOLD, HEAVY, ULTRAHEAVY = "SEMIBOLD", "BOLD", "ULTRABOLD", "HEAVY", "ULTRAHEAVY"
ITALIC, OBLIQUE = "ITALIC", "OBLIQUE"
BLACK = "#000000"
GRAY = GREY = "#888888"
LIGHT_GRAY = LIGHT_GREY = "#BBBBBB"
DARK_GRAY = DARK_GREY = "#444444"
GREY_A = GRAY_A = "#DDDDDD"
GREY_B = GRAY_B = "#BBBBBB"
GREY_C = GRAY_C = "#888888"
GREY_D = GRAY_D = "#444444"
GREY_E = GRAY_E = "#222222"
GREY_BROWN = GRAY_BROWN = "#736357"
BLUE_A, BLUE_B, BLUE_C, BLUE_D, BLUE_E = "#C7E9F1", "#9CDCEB", "#58C4DD", "#29ABCA", "#236B8E"
TEAL_A, TEAL_B, TEAL_C, TEAL_D, TEAL_E = "#ACEAD7", "#76DDC0", "#5CD0B3", "#55C1A7", "#49A88F"
GREEN_A, GREEN_B, GREEN_C, GREEN_D, GREEN_E = "#C9E2AE", "#A6CF8C", "#83C167", "#77B05D", "#699C52"
YELLOW_A, YELLOW_B, YELLOW_C, YELLOW_D, YELLOW_E = "#FFF1B6", "#FFEA94", "#FFFF00", "#F4D345", "#E8C11C"
GOLD_A, GOLD_B, GOLD_C, GOLD_D, GOLD_E = "#F7C797", "#F9B775", "#F0AC5F", "#E1A158", "#C78D46"
RED_A, RED_B, RED_C, RED_D, RED_E = "#F7A1A3", "#FF8080", "#FC6255", "#E65A4C", "#CF5044"
MAROON_A, MAROON_B, MAROON_C, MAROON_D, MAROON_E = "#ECABC1", "#EC92AB", "#C55F73", "#A24D61", "#94424F"
PURPLE_A, PURPLE_B, PURPLE_C, PURPLE_D, PURPLE_E = "#CAA3E8", "#B189C6", "#9A72AC", "#715582", "#644172"
BLUE, TEAL, GREEN, YELLOW, GOLD, RED, MAROON, PURPLE = BLUE_C, TEAL_C, GREEN_C, YELLOW_C, GOLD_C, RED_C, MAROON_C, PURPLE_C
PINK = "#D147BD"
LIGHT_PINK = "#DC75CD"
ORANGE = "#FF862F"
LIGHT_BROWN = "#CD853F"
DARK_BROWN = "#8B4513"
DARK_BLUE = "#236B8E"


class _Config:
    def __init__(self):
        self.frame_rate = 30
        self.background_color = BLACK
        self.frame_width = FRAME_WIDTH
        self.frame_height = FRAME_HEIGHT
        # A style fills these in (_apply_style); WHITE / "" is manim's plain look, so nothing changes without a style.
        self.default_text_color = WHITE
        self.default_stroke_color = WHITE
        self.text_font_css = ""


config = _Config()

# A colour that a style leaves to the default: resolved from config when the object is built, not pinned at import.
_UNSET = object()


def _resolve_text_color(color):
    return (getattr(config, "default_text_color", None) or WHITE) if color is _UNSET else color


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def color_to_rgb(c):
    if c is None:
        return np.array([1.0, 1.0, 1.0])
    if isinstance(c, ManimColor):
        return c.rgb.copy()
    if isinstance(c, str):
        h = c.lstrip("#")
        if len(h) == 3:
            h = "".join(ch * 2 for ch in h)
        if len(h) == 6 and all(ch in "0123456789abcdefABCDEF" for ch in h):
            return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])
        # A colour by name, as a string ("red", "light_grey"): the constant of that name. Anything else is said
        # plainly, with the nearest name, not as int()'s "invalid literal for base 16"
        names = {k: v for k, v in globals().items() if k.isupper() and isinstance(v, str) and v.startswith("#")}
        key = c.strip().upper().replace(" ", "_")
        if key in names:
            return color_to_rgb(names[key])
        near = difflib.get_close_matches(key, sorted(names), n=1, cutoff=0.6)
        hint = f" Did you mean '{near[0]}'?" if near else ""
        raise ValueError(f"{c!r} isn't a colour: use a name like BLUE (no quotes) or a hex code like \"#58C4DD\".{hint}")
    arr = np.array(c, dtype=float)
    if arr.max() > 1:
        arr = arr / 255
    return arr[:3]


class ManimColor:
    def __init__(self, value):
        self.rgb = color_to_rgb(value)

    def to_hex(self):
        return "#" + "".join(f"{int(round(v * 255)):02X}" for v in self.rgb)

    def interpolate(self, other, alpha):
        return ManimColor((1 - alpha) * self.rgb + alpha * color_to_rgb(other))


def rgb_to_hex(rgb):
    return ManimColor(rgb).to_hex()


def interpolate_color(c1, c2, alpha):
    return rgb_to_hex((1 - alpha) * color_to_rgb(c1) + alpha * color_to_rgb(c2))


def color_gradient(colors, n):
    if n <= 1:
        return [colors[0]]
    rgbs = [color_to_rgb(c) for c in colors]
    out = []
    for i in range(n):
        t = i / (n - 1) * (len(rgbs) - 1)
        j = min(int(t), len(rgbs) - 2)
        out.append(rgb_to_hex(rgbs[j] * (1 - (t - j)) + rgbs[j + 1] * (t - j)))
    return out


def average_color(*colors):
    return rgb_to_hex(np.mean([color_to_rgb(c) for c in colors], axis=0))


def invert_color(color):
    return rgb_to_hex(1 - color_to_rgb(color))


def random_color():
    import random
    return random.choice([v for k, v in globals().items() if k.isupper() and k.endswith(("_A", "_B", "_C", "_D", "_E"))])


def random_bright_color():
    return interpolate_color(random_color(), WHITE, 0.5)


def interpolate(a, b, alpha):
    return (1 - alpha) * a + alpha * b


def _vec(p):
    p = np.array(p, dtype=float).ravel()
    if p.size == 2:
        p = np.append(p, 0.0)
    return p


def rotation_matrix(angle, axis=OUT):
    axis = _vec(axis)
    axis = axis / (np.linalg.norm(axis) or 1)
    x, y, z = axis
    c, s = math.cos(angle), math.sin(angle)
    C = 1 - c
    return np.array([
        [c + x * x * C, x * y * C - z * s, x * z * C + y * s],
        [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
        [z * x * C - y * s, z * y * C + x * s, c + z * z * C],
    ])


def partial_bezier(curve, a, b):
    """Sub-curve of a cubic bezier (4x3) between params a and b."""
    if a == 0 and b == 1:
        return curve.copy()
    if b <= a:
        p = _bezier_point(curve, a)
        return np.array([p, p, p, p])

    def split_right(c, t):  # portion [t, 1]
        p0, p1, p2, p3 = c
        p01, p12, p23 = p0 + t * (p1 - p0), p1 + t * (p2 - p1), p2 + t * (p3 - p2)
        p012, p123 = p01 + t * (p12 - p01), p12 + t * (p23 - p12)
        p0123 = p012 + t * (p123 - p012)
        return np.array([p0123, p123, p23, p3])

    def split_left(c, t):  # portion [0, t]
        p0, p1, p2, p3 = c
        p01, p12, p23 = p0 + t * (p1 - p0), p1 + t * (p2 - p1), p2 + t * (p3 - p2)
        p012, p123 = p01 + t * (p12 - p01), p12 + t * (p23 - p12)
        p0123 = p012 + t * (p123 - p012)
        return np.array([p0, p01, p012, p0123])

    c = split_right(curve, a) if a > 0 else curve
    if b < 1:
        c = split_left(c, (b - a) / (1 - a))
    return c


def _bezier_point(c, t):
    s = 1 - t
    return s ** 3 * c[0] + 3 * s * s * t * c[1] + 3 * s * t * t * c[2] + t ** 3 * c[3]


def _line_curve(a, b):
    return np.array([a, a + (b - a) / 3, a + 2 * (b - a) / 3, b])


def _arc_points(radius, start_angle, angle, n_components=None):
    if n_components is None:
        n_components = max(2, int(math.ceil(abs(angle) / (TAU / 8))))
    pts = []
    d = angle / n_components
    k = 4 / 3 * math.tan(d / 4)
    for i in range(n_components):
        a0 = start_angle + i * d
        a1 = a0 + d
        p0 = np.array([math.cos(a0), math.sin(a0), 0]) * radius
        p3 = np.array([math.cos(a1), math.sin(a1), 0]) * radius
        t0 = np.array([-math.sin(a0), math.cos(a0), 0]) * radius * k
        t1 = np.array([-math.sin(a1), math.cos(a1), 0]) * radius * k
        pts.extend([p0, p0 + t0, p3 - t1, p3])
    return np.array(pts)


def _smooth_curves(anchors):
    """Catmull-Rom spline through anchors, as cubic beziers."""
    anchors = np.array(anchors, dtype=float)
    n = len(anchors)
    if n < 2:
        return np.zeros((0, 3))
    out = []
    for i in range(n - 1):
        p0 = anchors[max(i - 1, 0)]
        p1, p2 = anchors[i], anchors[i + 1]
        p3 = anchors[min(i + 2, n - 1)]
        out.extend([p1, p1 + (p2 - p0) / 6, p2 - (p3 - p1) / 6, p2])
    return np.array(out)


# --- rate functions --------------------------------------------------------

def linear(t):
    return t


def _sigmoid(x):
    return 1 / (1 + math.exp(-x))


def smooth(t, inflection=10.0):
    err = _sigmoid(-inflection / 2)
    return min(max((_sigmoid(inflection * (t - 0.5)) - err) / (1 - 2 * err), 0), 1)


def rush_into(t):
    return 2 * smooth(t / 2.0)


def rush_from(t):
    return 2 * smooth(t / 2.0 + 0.5) - 1


def there_and_back(t):
    return smooth(2 * t if t < 0.5 else 2 * (1 - t))


def double_smooth(t):
    return 0.5 * smooth(2 * t) if t < 0.5 else 0.5 * (1 + smooth(2 * t - 1))


def ease_in_out_sine(t):
    return -(math.cos(PI * t) - 1) / 2


def ease_out_cubic(t):
    return 1 - (1 - t) ** 3


def ease_in_cubic(t):
    return t ** 3


def ease_out_bounce(t):
    n1, d1 = 7.5625, 2.75
    if t < 1 / d1:
        return n1 * t * t
    if t < 2 / d1:
        t -= 1.5 / d1
        return n1 * t * t + 0.75
    if t < 2.5 / d1:
        t -= 2.25 / d1
        return n1 * t * t + 0.9375
    t -= 2.625 / d1
    return n1 * t * t + 0.984375


def wiggle(t, wiggles=2):
    return there_and_back(t) * math.sin(wiggles * PI * t)


def lingering(t):
    return min(max(t / 0.8, 0), 1)  # the whole move in the first 80%, then still


def exponential_decay(t, half_life=0.1):
    return 1 - math.exp(-t / half_life)


def running_start(t, pull_factor=-0.5):
    # a little back first, then on (a cubic Bezier through 0, 0, pull, pull, 1, 1, 1)
    c = [0, 0, pull_factor, pull_factor, 1, 1, 1]
    n = len(c) - 1
    return sum(math.comb(n, k) * (1 - t) ** (n - k) * t ** k * c[k] for k in range(n + 1))


def not_quite_there(func=smooth, proportion=0.7):
    return lambda t, *a, **k: proportion * func(t, *a, **k)


def squish_rate_func(func, a=0.4, b=0.6):
    def squished(t):
        if a == b:
            return float(t >= a)
        return func(min(max((t - a) / (b - a), 0), 1))
    return squished


def _ease(name, fn):
    globals()[name] = fn
    fn.__name__ = name


_C1, _C2, _C3, _C4, _C5 = 1.70158, 1.70158 * 1.525, 2.70158, TAU / 3, TAU / 4.5
for _n, _f in {
    "ease_in_sine": lambda t: 1 - math.cos(t * PI / 2),
    "ease_out_sine": lambda t: math.sin(t * PI / 2),
    "ease_in_quad": lambda t: t * t,
    "ease_out_quad": lambda t: 1 - (1 - t) ** 2,
    "ease_in_out_quad": lambda t: 2 * t * t if t < 0.5 else 1 - (-2 * t + 2) ** 2 / 2,
    "ease_in_out_cubic": lambda t: 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2,
    "ease_in_quart": lambda t: t ** 4,
    "ease_out_quart": lambda t: 1 - (1 - t) ** 4,
    "ease_in_out_quart": lambda t: 8 * t ** 4 if t < 0.5 else 1 - (-2 * t + 2) ** 4 / 2,
    "ease_in_quint": lambda t: t ** 5,
    "ease_out_quint": lambda t: 1 - (1 - t) ** 5,
    "ease_in_out_quint": lambda t: 16 * t ** 5 if t < 0.5 else 1 - (-2 * t + 2) ** 5 / 2,
    "ease_in_expo": lambda t: 0 if t == 0 else 2 ** (10 * t - 10),
    "ease_out_expo": lambda t: 1 if t == 1 else 1 - 2 ** (-10 * t),
    "ease_in_out_expo": lambda t: 0 if t == 0 else 1 if t == 1 else (2 ** (20 * t - 10) / 2 if t < 0.5 else (2 - 2 ** (-20 * t + 10)) / 2),
    "ease_in_circ": lambda t: 1 - math.sqrt(1 - t * t),
    "ease_out_circ": lambda t: math.sqrt(1 - (t - 1) ** 2),
    "ease_in_out_circ": lambda t: (1 - math.sqrt(1 - (2 * t) ** 2)) / 2 if t < 0.5 else (math.sqrt(1 - (-2 * t + 2) ** 2) + 1) / 2,
    "ease_in_back": lambda t: _C3 * t ** 3 - _C1 * t * t,
    "ease_out_back": lambda t: 1 + _C3 * (t - 1) ** 3 + _C1 * (t - 1) ** 2,
    "ease_in_out_back": lambda t: ((2 * t) ** 2 * ((_C2 + 1) * 2 * t - _C2)) / 2 if t < 0.5 else ((2 * t - 2) ** 2 * ((_C2 + 1) * (t * 2 - 2) + _C2) + 2) / 2,
    "ease_in_elastic": lambda t: t if t in (0, 1) else -(2 ** (10 * t - 10)) * math.sin((t * 10 - 10.75) * _C4),
    "ease_out_elastic": lambda t: t if t in (0, 1) else 2 ** (-10 * t) * math.sin((t * 10 - 0.75) * _C4) + 1,
    "ease_in_out_elastic": lambda t: t if t in (0, 1) else (-(2 ** (20 * t - 10) * math.sin((20 * t - 11.125) * _C5)) / 2 if t < 0.5 else (2 ** (-20 * t + 10) * math.sin((20 * t - 11.125) * _C5)) / 2 + 1),
    "ease_in_bounce": lambda t: 1 - ease_out_bounce(1 - t),
    "ease_in_out_bounce": lambda t: (1 - ease_out_bounce(1 - 2 * t)) / 2 if t < 0.5 else (1 + ease_out_bounce(2 * t - 1)) / 2,
}.items():
    _ease(_n, _f)


class rate_functions:
    linear = staticmethod(linear)
    smooth = staticmethod(smooth)
    rush_into = staticmethod(rush_into)
    rush_from = staticmethod(rush_from)
    there_and_back = staticmethod(there_and_back)
    double_smooth = staticmethod(double_smooth)
    ease_in_out_sine = staticmethod(ease_in_out_sine)
    ease_out_cubic = staticmethod(ease_out_cubic)
    ease_in_cubic = staticmethod(ease_in_cubic)
    ease_out_bounce = staticmethod(ease_out_bounce)
    wiggle = staticmethod(wiggle)
    lingering = staticmethod(lingering)
    exponential_decay = staticmethod(exponential_decay)
    running_start = staticmethod(running_start)
    not_quite_there = staticmethod(not_quite_there)
    squish_rate_func = staticmethod(squish_rate_func)


for _n in [k for k in globals() if k.startswith("ease_")]:
    setattr(rate_functions, _n, staticmethod(globals()[_n]))


# ---------------------------------------------------------------------------
# Source tracking: which line of the user's scene created a mobject
# ---------------------------------------------------------------------------

USER_FILENAME = "<scene>"


def _user_line():
    f = _user_frame()
    return f.f_lineno if f is not None else 0


def _user_frame():
    f = sys._getframe(1)
    while f is not None:
        if f.f_code.co_filename == USER_FILENAME:
            return f
        f = f.f_back
    return None


def _made_line():
    """Where a thing is made, as the timeline sees it: the line of construct() running now (grid_b = grid(...), not
    the line inside the helper grid() that builds it), else the user's code nearest."""
    f = _construct_frame()
    return f.f_lineno if f is not None else _user_line()


def _construct_frame():
    """construct()'s own frame, from anywhere below it on the stack (a helper it calls included)."""
    f = sys._getframe(1)
    while f is not None:
        if f.f_code.co_filename == USER_FILENAME and f.f_code.co_name == "construct":
            return f
        f = f.f_back
    return None


def _lane(mob, frame):
    """The timeline lane for a mobject: the user's variable holding it, or one that contains it."""
    local = frame.f_locals if frame is not None else {}
    for k, v in local.items():
        if v is mob:
            return k, v
    for k, v in local.items():
        if isinstance(v, Mobject) and any(x is mob for x in v.get_family()):
            return k, v
    return mob.name, mob


def _leaves(anim, t0, t1, groups=None, inside=None, depth=0):
    """Each animation inside a group (LaggedStart, Succession…), with when it runs, in seconds into the play: a
    group's are staggered through its time. With groups (a list), each group met is put in it, in the order the code
    writes them (a group before what's in it), as { fn, t0, t1, depth, parent }; each animation comes with the index
    there of the innermost group it's in (None: in none)."""
    if isinstance(anim, AnimationGroup) and anim.animations and anim.max_end > 0:
        here = inside
        if groups is not None and not getattr(anim, "_unwritten", False):
            here = len(groups)
            groups.append({"fn": getattr(anim, "_made_by", type(anim).__name__), "t0": t0, "t1": t1, "depth": depth,
                           "parent": inside, "lag_ratio": anim.group_lag})
        for a, (s, e) in zip(anim.animations, anim.timings):
            yield from _leaves(a, t0 + (t1 - t0) * s / anim.max_end, t0 + (t1 - t0) * e / anim.max_end, groups, here, depth + 1)
    else:
        yield anim, t0, t1, inside


def _targets(anim):
    """The mobjects an animation acts on, looking through groups."""
    if isinstance(anim, AnimationGroup):
        return [m for a in anim.animations for m in _targets(a)]
    if getattr(anim, "lane_target", None) is not None:  # Circumscribe, Flash: on what they point out
        return [anim.lane_target]
    return [anim.mobject] if anim.mobject is not None and not isinstance(anim, Wait) else []


# ---------------------------------------------------------------------------
# Mobjects
# ---------------------------------------------------------------------------

# Keywords manim's things take that nothing here does (the shim lets them be)
_MANIM_KWARGS = {
    "sheen_factor", "sheen_direction", "z_index", "name", "background_stroke_width", "background_stroke_color",
    "background_stroke_opacity", "joint_type", "cap_style", "line_spacing", "slant", "disable_ligatures", "tex_template",
    "arg_separator", "substrings_to_isolate", "tex_to_color_map", "t2c", "t2f", "t2s", "t2w", "gradient", "dim",
    "target", "shade_in_3d", "tip_shape", "tip_style", "should_center", "unit", "include_sign", "group_with_commas",
    "edge_to_fix", "use_svg_cache", "make_smooth_after_applying_functions", "close_new_points",
    "tolerance_for_point_equality", "n_points_per_cubic_curve", "max_stroke_width_to_length_ratio", "mob_class",
    "fill_color", "stroke_color", "stroke_opacity", "fill_opacity", "stroke_width", "color", "height", "width",
    # ...and animations
    "suspend_mobject_updating", "remover", "introducer", "reverse_rate_function", "use_override", "path_func",
    "_on_finish", "group", "path_arc_axis", "path_arc_centers", "replace_mobject_with_target_in_scene",
}

# What a thing's making takes, by keyword: every __init__ up its classes (cached per class)
_KNOWN_KWARGS = {}
_ALL_KWARGS = None  # every keyword any thing here takes


def _init_kwargs(cls):
    known = _KNOWN_KWARGS.get(cls)
    if known is None:
        known = set()
        for k in cls.__mro__:
            init = k.__dict__.get("__init__")
            if init:
                known |= {n for n, p in inspect.signature(init).parameters.items()
                          if p.kind in (p.POSITIONAL_OR_KEYWORD, p.KEYWORD_ONLY) and n != "self"}
        _KNOWN_KWARGS[cls] = known
    return known


def _kwarg_typos(cls, kwargs):
    """A keyword that's no word manim uses but one slip from one this thing takes (fill_opacty) raises, as manim itself
    would, naming the one meant. A real word (height on a Text, sheen_factor) is let be: manim may take it somewhere the
    shim doesn't draw, and stopping a scene that runs in manim would be worse than missing a slip."""
    global _ALL_KWARGS
    if not kwargs:
        return
    known = _init_kwargs(cls)
    if _ALL_KWARGS is None:
        everything, todo = set(), [Mobject, Animation]
        while todo:
            c = todo.pop()
            everything |= _init_kwargs(c)
            todo.extend(c.__subclasses__())
        _ALL_KWARGS = everything | _MANIM_KWARGS
    for key in kwargs:
        if key in known or key in _ALL_KWARGS:
            continue
        near = difflib.get_close_matches(key, sorted(known), n=1, cutoff=0.8)
        if near:
            raise TypeError(f"{cls.__name__}() got an unexpected keyword argument '{key}'. Did you mean '{near[0]}'?")


class Mobject:
    drawable = False
    z_index = 0  # drawn over what has less, whatever the order they were added in (manim's rule)
    _behind = False  # drawn before the mobject it's part of, not after (a background rectangle)

    def __init__(self, color=None, **kwargs):
        _kwarg_typos(type(self), kwargs)
        if kwargs.get("z_index"):
            self.z_index = kwargs["z_index"]
        self.points = np.zeros((0, 3))
        self.submobjects = []
        self.updaters = []
        self.text = None
        self.reveal = 1.0
        self.font = 0
        self.stroke_rgba = np.array([1.0, 1.0, 1.0, 1.0])
        self.fill_rgba = np.array([1.0, 1.0, 1.0, 0.0])
        self.stroke_width = 0.0
        self._src = _made_line()
        self.name = type(self).__name__

    # --- family ---------------------------------------------------------
    def add(self, *mobs):
        for m in mobs:
            if m is self:
                raise ValueError("Mobject cannot contain itself")
            if m not in self.submobjects:
                self.submobjects.append(m)
        return self

    def remove(self, *mobs):
        for m in mobs:
            if m in self.submobjects:
                self.submobjects.remove(m)
        return self

    def get_family(self):
        out = [self]
        for s in self.submobjects:
            out.extend(s.get_family())
        return out

    def family_members_with_points(self):
        return [m for m in self.get_family() if len(m.points) > 0]

    def __getitem__(self, i):
        if isinstance(i, slice):
            return VGroup(*self.submobjects[i])
        return self.submobjects[i]

    def __iter__(self):
        return iter(self.submobjects)

    def __len__(self):
        return len(self.submobjects)

    def __bool__(self):
        # As in manim, where a thing's length counts itself (if it's drawn) and its parts: `if circle:` is true, and
        # only an empty group is false. (Here the length counts only the parts, which made every shape false.)
        return bool(self.submobjects) or not isinstance(self, VGroup)

    def copy(self):
        new = _copy.deepcopy(self)
        new._lane_from = (self, "copy of")  # an unnamed copy's lane is named for what it copies
        return new

    def __deepcopy__(self, memo):
        cls = self.__class__
        new = cls.__new__(cls)
        memo[id(self)] = new
        for k, v in self.__dict__.items():
            if k == "updaters":
                new.updaters = list(v)
            elif k == "_lane_from":
                new._lane_from = v  # points at the original; never a copy of it
            elif callable(v) and not isinstance(v, Mobject):
                setattr(new, k, v)
            elif isinstance(v, np.ndarray):
                setattr(new, k, v.copy())
            else:
                setattr(new, k, _copy.deepcopy(v, memo))
        return new

    # --- geometry -------------------------------------------------------
    def get_all_points(self):
        pts = [m.points for m in self.get_family() if m.drawable and len(m.points)]
        if not pts:
            pts = [m.points for m in self.get_family() if len(m.points)]
        return np.vstack(pts) if pts else np.zeros((1, 3))

    def _bbox(self):
        pts = self.get_all_points()
        return pts.min(axis=0), pts.max(axis=0)

    def get_critical_point(self, direction):
        lo, hi = self._bbox()
        mid = (lo + hi) / 2
        d = _vec(direction)
        return np.where(d > 0, hi, np.where(d < 0, lo, mid))

    def get_center(self):
        return self.get_critical_point(ORIGIN)

    def get_boundary_point(self, direction):
        """The point of its outline furthest that way (the top of a circle for UP, not its box's corner)."""
        # Points on the curves themselves: a curve's handles lie off it (a circle's top has two, either side)
        pts = [m.point_from_proportion(a) for m in self.family_members_with_points()
               if hasattr(m, "point_from_proportion") for a in np.linspace(0, 1, 361)]
        pts = np.array(pts) if pts else self.get_all_points()
        if len(pts) == 0:
            return self.get_center()
        d = _vec(direction)
        best = pts @ d
        top = best.max()
        # several as far (a square's side, for UP): the middle of them, as manim gives
        tied = pts[best >= top - 1e-6]
        return (tied.min(axis=0) + tied.max(axis=0)) / 2

    def get_top(self):
        return self.get_critical_point(UP)

    def get_bottom(self):
        return self.get_critical_point(DOWN)

    def get_left(self):
        return self.get_critical_point(LEFT)

    def get_right(self):
        return self.get_critical_point(RIGHT)

    def get_corner(self, d):
        return self.get_critical_point(d)

    def get_edge_center(self, d):
        return self.get_critical_point(d)

    def get_start(self):
        return self.points[0].copy()

    def get_end(self):
        return self.points[-1].copy()

    def get_x(self):
        return float(self.get_center()[0])

    def get_y(self):
        return float(self.get_center()[1])

    def get_width(self):
        lo, hi = self._bbox()
        return float(hi[0] - lo[0])

    def get_height(self):
        lo, hi = self._bbox()
        return float(hi[1] - lo[1])

    @property
    def width(self):
        return self.get_width()

    @width.setter
    def width(self, w):
        self.scale_to_fit_width(w)

    @property
    def height(self):
        return self.get_height()

    @height.setter
    def height(self, h):
        self.scale_to_fit_height(h)

    def apply_points_function(self, fn, about_point=None, about_edge=ORIGIN):
        if about_point is None:
            about_point = self.get_critical_point(about_edge)
        for m in self.get_family():
            if len(m.points):
                m.points = fn(m.points - about_point) + about_point
        return self

    def shift(self, *vectors):
        v = sum((_vec(x) for x in vectors), np.zeros(3))
        for m in self.get_family():
            if len(m.points):
                m.points = m.points + v
        return self

    def scale(self, factor, about_point=None, about_edge=ORIGIN, **kwargs):
        f = np.array(factor, dtype=float)
        return self.apply_points_function(lambda p: p * f, about_point, about_edge)

    def stretch(self, factor, dim, **kwargs):
        def fn(p):
            p = p.copy()
            p[:, dim] *= factor
            return p
        return self.apply_points_function(fn, kwargs.get("about_point"), kwargs.get("about_edge", ORIGIN))

    def rotate(self, angle, axis=OUT, about_point=None, **kwargs):
        R = rotation_matrix(angle, axis)
        return self.apply_points_function(lambda p: p @ R.T, about_point, kwargs.get("about_edge", ORIGIN))

    def flip(self, axis=UP, **kwargs):
        return self.rotate(PI, axis, **kwargs)

    def move_to(self, point_or_mobject, aligned_edge=ORIGIN, coor_mask=np.array([1, 1, 1])):
        if isinstance(point_or_mobject, Mobject):
            target = point_or_mobject.get_critical_point(aligned_edge)
        else:
            target = _vec(point_or_mobject)
        here = self.get_critical_point(aligned_edge)
        return self.shift((target - here) * coor_mask)

    def center(self):
        return self.move_to(ORIGIN)

    def next_to(self, mobject_or_point, direction=RIGHT, buff=DEFAULT_MOBJECT_TO_MOBJECT_BUFFER,
                aligned_edge=ORIGIN, **kwargs):
        direction = _vec(direction)
        aligned_edge = _vec(aligned_edge)
        if isinstance(mobject_or_point, Mobject):
            target = mobject_or_point.get_critical_point(aligned_edge + direction)
        else:
            target = _vec(mobject_or_point)
        here = self.get_critical_point(aligned_edge - direction)
        return self.shift(target - here + buff * direction)

    def to_edge(self, edge=LEFT, buff=DEFAULT_MOBJECT_TO_EDGE_BUFFER):
        return self.align_on_border(edge, buff)

    def to_corner(self, corner=DL, buff=DEFAULT_MOBJECT_TO_EDGE_BUFFER):
        return self.align_on_border(corner, buff)

    def align_on_border(self, direction, buff=DEFAULT_MOBJECT_TO_EDGE_BUFFER):
        direction = _vec(direction)
        target = np.sign(direction) * np.array([FRAME_X_RADIUS, FRAME_Y_RADIUS, 0])
        here = self.get_critical_point(direction)
        shift = target - here - direction * buff
        return self.shift(shift * np.abs(np.sign(direction)))

    def align_to(self, mobject_or_point, direction=ORIGIN):
        direction = _vec(direction)
        if isinstance(mobject_or_point, Mobject):
            point = mobject_or_point.get_critical_point(direction)
        else:
            point = _vec(mobject_or_point)
        here = self.get_critical_point(direction)
        mask = np.abs(np.sign(direction))
        return self.shift((point - here) * mask)

    def set_x(self, x):
        return self.shift(RIGHT * (x - self.get_x()))

    def set_y(self, y):
        return self.shift(UP * (y - self.get_y()))

    def scale_to_fit_width(self, w, **kwargs):
        cur = self.get_width()
        return self.scale(w / cur, **kwargs) if cur else self

    def scale_to_fit_height(self, h, **kwargs):
        cur = self.get_height()
        return self.scale(h / cur, **kwargs) if cur else self

    def set_width(self, w, **kwargs):
        return self.scale_to_fit_width(w, **kwargs)

    def set_height(self, h, **kwargs):
        return self.scale_to_fit_height(h, **kwargs)

    def stretch_to_fit_width(self, w, **kwargs):
        cur = self.get_width()
        return self.stretch(w / cur, 0, **kwargs) if cur else self

    def stretch_to_fit_height(self, h, **kwargs):
        cur = self.get_height()
        return self.stretch(h / cur, 1, **kwargs) if cur else self

    def get_z(self):
        return self.get_center()[2]

    def set_z(self, z):
        return self.shift(OUT * (z - self.get_z()))

    def get_zenith(self):
        return self.get_critical_point(OUT)

    def get_nadir(self):
        return self.get_critical_point(IN)

    def get_start_and_end(self):
        return self.get_start(), self.get_end()

    def length_over_dim(self, dim):
        lo, hi = self._bbox()
        return hi[dim] - lo[dim]

    def has_points(self):
        return len(self.points) > 0

    def get_num_points(self):
        return len(self.points)

    def apply_function(self, function, **kwargs):
        for m in self.get_family():
            if len(m.points):
                m.points = np.array([function(p) for p in m.points], dtype=float)
        return self

    def apply_matrix(self, matrix, about_point=ORIGIN, **kwargs):
        full = np.identity(3)
        mat = np.array(matrix, dtype=float)
        full[:mat.shape[0], :mat.shape[1]] = mat
        about = _vec(about_point)
        return self.apply_function(lambda p: about + full @ (p - about))

    def rotate_about_origin(self, angle, axis=OUT):
        return self.rotate(angle, axis, about_point=ORIGIN)

    def add_to_back(self, *mobjects):
        self.submobjects = list(mobjects) + [m for m in self.submobjects if m not in mobjects]
        return self

    def set_submobjects(self, submobject_list):
        self.submobjects = list(submobject_list)
        return self

    def invert(self, recursive=False):
        self.submobjects.reverse()
        if recursive:
            for s in self.submobjects:
                s.invert(True)
        return self

    def shuffle(self, recurse=False):
        import random
        random.shuffle(self.submobjects)
        if recurse:
            for s in self.submobjects:
                s.shuffle(True)
        return self

    def sort(self, point_to_num_func=lambda p: p[0], submob_func=None):
        key = submob_func or (lambda m: point_to_num_func(m.get_center()))
        self.submobjects.sort(key=key)
        return self

    def reverse_points(self):
        for m in self.get_family():
            m.points = m.points[::-1].copy()
        return self

    def suspend_updating(self, recursive=True):
        for m in (self.get_family() if recursive else [self]):
            m._updating_suspended = True
        return self

    def resume_updating(self, recursive=True):
        for m in (self.get_family() if recursive else [self]):
            m._updating_suspended = False
        return self

    def get_fill_color(self):
        return rgb_to_hex(self.fill_rgba[:3])

    def get_stroke_color(self):
        return rgb_to_hex(self.stroke_rgba[:3])

    def get_stroke_width(self):
        return self.stroke_width

    def get_stroke_opacity(self):
        return float(self.stroke_rgba[3])

    # Another mobject's size, place or look, taken on
    def match_width(self, mobject, stretch=False, **kwargs):
        fit = self.stretch_to_fit_width if stretch else self.scale_to_fit_width
        return fit(mobject.get_width(), **kwargs)

    def match_height(self, mobject, stretch=False, **kwargs):
        fit = self.stretch_to_fit_height if stretch else self.scale_to_fit_height
        return fit(mobject.get_height(), **kwargs)

    def match_x(self, mobject, direction=ORIGIN):
        side = _vec(direction) * np.array([1, 0, 0])  # an edge given: that edge of each lined up, else the centres
        return self.align_to(mobject, side) if np.any(side) else self.set_x(mobject.get_x())

    def match_y(self, mobject, direction=ORIGIN):
        side = _vec(direction) * np.array([0, 1, 0])  # an edge given: that edge of each lined up, else the centres
        return self.align_to(mobject, side) if np.any(side) else self.set_y(mobject.get_y())

    def match_color(self, mobject):
        return self.set_color(mobject.get_color())

    def match_style(self, mobject, family=True):
        pairs = zip(self.get_family(), mobject.get_family()) if family else [(self, mobject)]
        for m, o in pairs:
            m.fill_rgba, m.stroke_rgba = o.fill_rgba.copy(), o.stroke_rgba.copy()
            m.stroke_width = o.stroke_width
        return self

    def arrange(self, direction=RIGHT, buff=DEFAULT_MOBJECT_TO_MOBJECT_BUFFER, center=True, **kwargs):
        for a, b in zip(self.submobjects, self.submobjects[1:]):
            b.next_to(a, direction, buff, **kwargs)
        if center:
            self.center()
        return self

    def arrange_in_grid(self, rows=None, cols=None, buff=MED_SMALL_BUFF, **kwargs):
        n = len(self.submobjects)
        if rows is None and cols is None:
            cols = int(math.ceil(math.sqrt(n)))
        if cols is None:
            cols = int(math.ceil(n / rows))
        rows = int(math.ceil(n / cols))
        cw = max((m.get_width() for m in self.submobjects), default=0)
        ch = max((m.get_height() for m in self.submobjects), default=0)
        for i, m in enumerate(self.submobjects):
            r, c = divmod(i, cols)
            m.move_to(np.array([c * (cw + buff), -r * (ch + buff), 0]))
        return self.center()

    # --- style ------------------------------------------------------------
    def set_color(self, color=None, family=True):
        rgb = color_to_rgb(color)
        for m in self.get_family() if family else [self]:
            m.stroke_rgba[:3] = rgb
            m.fill_rgba[:3] = rgb
        return self

    def set_fill(self, color=None, opacity=None, family=True):
        for m in self.get_family() if family else [self]:
            if color is not None:
                m.fill_rgba[:3] = color_to_rgb(color)
            if opacity is not None:
                m.fill_rgba[3] = opacity
        return self

    def set_stroke(self, color=None, width=None, opacity=None, family=True):
        for m in self.get_family() if family else [self]:
            if color is not None:
                m.stroke_rgba[:3] = color_to_rgb(color)
            if width is not None:
                m.stroke_width = width
            if opacity is not None:
                m.stroke_rgba[3] = opacity
        return self

    def set_style(self, fill_color=None, fill_opacity=None, stroke_color=None, stroke_width=None,
                  stroke_opacity=None, **kwargs):
        self.set_fill(fill_color, fill_opacity)
        return self.set_stroke(stroke_color, stroke_width, stroke_opacity)

    def set_opacity(self, opacity):
        for m in self.get_family():
            m.stroke_rgba[3] = opacity
            m.fill_rgba[3] = opacity
        return self

    def fade(self, darkness=0.5):
        for m in self.get_family():
            m.stroke_rgba[3] *= 1 - darkness
            m.fill_rgba[3] *= 1 - darkness
        return self

    def set_color_by_gradient(self, *colors):
        members = self.family_members_with_points()
        for m, c in zip(members, color_gradient(colors, len(members))):
            m.set_color(c, family=False)
        return self

    def get_color(self):
        src = self.stroke_rgba if self.stroke_width > 0 else self.fill_rgba
        return rgb_to_hex(src[:3])

    def get_fill_opacity(self):
        return float(self.fill_rgba[3])

    def set_z_index(self, z_index_value, family=True):
        for m in (self.get_family() if family else [self]):
            m.z_index = z_index_value
        return self

    def add_background_rectangle(self, color=None, opacity=0.75, **kwargs):
        """A dark box behind it (part of it: it moves with it), so it reads over whatever's beneath."""
        rect = BackgroundRectangle(self, color=color or BLACK, fill_opacity=opacity, **kwargs)
        rect._src, rect._behind, rect.z_index = self._src, True, self.z_index
        self.submobjects.insert(0, rect)
        self.background_rectangle = rect
        return self

    def _draw_order(self):
        """Its family as drawn: a part marked _behind before it, the rest after."""
        behind = [s for s in self.submobjects if s._behind]
        out = [d for b in behind for d in b._draw_order()] + [self]
        for s in self.submobjects:
            if not s._behind:
                out.extend(s._draw_order())
        return out

    # --- updaters ---------------------------------------------------------
    def add_updater(self, fn, call_updater=False):
        try:
            nargs = len(inspect.signature(fn).parameters)
        except (TypeError, ValueError):
            nargs = 1
        self.updaters.append((fn, nargs >= 2))
        if call_updater:
            self._run_updater(fn, nargs >= 2, 0)
        return self

    def remove_updater(self, fn):
        self.updaters = [(f, d) for f, d in self.updaters if f is not fn]
        return self

    def clear_updaters(self):
        for m in self.get_family():
            m.updaters = []
        return self

    def _run_updater(self, fn, wants_dt, dt):
        fn(self, dt) if wants_dt else fn(self)

    def update(self, dt=0):
        for m in self.get_family():
            if getattr(m, "_updating_suspended", False):  # suspend_updating(): held until resume_updating()
                continue
            for fn, wants_dt in list(m.updaters):
                m._run_updater(fn, wants_dt, dt)
        return self

    # --- transforms / interpolation ---------------------------------------
    def become(self, other):
        other = other.copy()
        self.points = other.points
        self.submobjects = other.submobjects
        self.text = other.text
        self.reveal = other.reveal
        self.font = other.font
        self.stroke_rgba = other.stroke_rgba
        self.fill_rgba = other.fill_rgba
        self.stroke_width = other.stroke_width
        self.drawable = other.drawable
        return self

    def interpolate_self(self, m1, m2, alpha):
        if m1.points.shape == m2.points.shape:
            self.points = interpolate(m1.points, m2.points, alpha)
        else:
            self.points = (m1 if alpha < 0.5 else m2).points.copy()
        self.stroke_rgba = interpolate(m1.stroke_rgba, m2.stroke_rgba, alpha)
        self.fill_rgba = interpolate(m1.fill_rgba, m2.fill_rgba, alpha)
        self.stroke_width = interpolate(m1.stroke_width, m2.stroke_width, alpha)
        self.reveal = interpolate(m1.reveal, m2.reveal, alpha)
        src = m1 if alpha < 0.5 else m2
        self.text, self.font, self.drawable = src.text, src.font, src.drawable
        return self

    def get_point_mobject(self, center=None):
        p = VectorizedPoint(self.get_center() if center is None else center)
        p.stroke_rgba = self.stroke_rgba.copy()
        p.fill_rgba = self.fill_rgba.copy()
        p.stroke_rgba[3] = 0
        p.fill_rgba[3] = 0
        p._src = self._src
        return p

    def pointwise_become_partial(self, mob, a, b):
        if self.text is not None:
            self.points = mob.points.copy()
            self.reveal = mob.reveal * b
            return self
        n = len(mob.points) // 4
        if n == 0:
            return self
        curves = mob.points.reshape(n, 4, 3)
        lo, hi = a * n, b * n
        i0, i1 = int(min(lo, n - 1)), int(min(hi, n - 1e-9))
        out = []
        for i in range(i0, i1 + 1):
            ta, tb = max(lo - i, 0), min(hi - i, 1)
            if tb <= ta and i != i0:
                continue
            out.append(partial_bezier(curves[i], ta, tb))
        self.points = np.vstack(out) if out else curves[0].copy()
        return self

    def generate_target(self):
        self.target = self.copy()
        return self.target

    def save_state(self):
        self.saved_state = self.copy()
        return self

    def restore(self):
        if getattr(self, "saved_state", None) is None:
            raise Exception("Trying to restore without having saved")
        return self.become(self.saved_state)

    def set(self, **kwargs):
        for k, v in kwargs.items():
            setattr(self, k, v)
        return self

    @property
    def animate(self):
        return _AnimationBuilder(self)

    def __repr__(self):
        return f"{self.name}"


def _align_points(m1, m2):
    if m1.text is not None or m2.text is not None:
        return
    n1, n2 = len(m1.points), len(m2.points)
    if n1 == n2:
        return
    # Empty mobjects and single points (VectorizedPoint) collapse onto one spot
    if n1 < 4:
        p = m1.points[0] if n1 else (m1.get_center() if m1.submobjects else m2.get_center())
        m1.points = np.repeat([p], n2, axis=0)
        return
    if n2 < 4:
        p = m2.points[0] if n2 else (m2.get_center() if m2.submobjects else m1.get_center())
        m2.points = np.repeat([p], n1, axis=0)
        return
    target = max(n1, n2) // 4
    for m in (m1, m2):
        cur = len(m.points) // 4
        if cur < target:
            m.points = _insert_curves(m.points, target - cur)


def _insert_curves(points, n):
    m = len(points) // 4
    curves = points.reshape(m, 4, 3)
    target = m + n
    split = np.zeros(m, dtype=int)
    for j in range(target):
        split[j * m // target] += 1
    out = []
    for c, k in zip(curves, split):
        for i in range(k):
            out.append(partial_bezier(c, i / k, (i + 1) / k))
    return np.vstack(out)


def _align_submobjects(m1, m2):
    n1, n2 = len(m1.submobjects), len(m2.submobjects)
    if n1 < n2:
        _add_n_more_submobjects(m1, n2 - n1)
    elif n2 < n1:
        _add_n_more_submobjects(m2, n1 - n2)


def _add_n_more_submobjects(m, n):
    if n == 0:
        return
    cur = len(m.submobjects)
    if cur == 0:
        m.submobjects = [m.get_point_mobject() for _ in range(n)]
        return
    target = cur + n
    repeat = (np.arange(target) * cur) // target
    split = [int((repeat == i).sum()) for i in range(cur)]
    new = []
    for sub, k in zip(m.submobjects, split):
        new.append(sub)
        for _ in range(1, k):
            new.append(sub.copy().fade(1))
    m.submobjects = new


def _null_point_align(m1, m2):
    """As manim does: when one side is a group with no points of its own and the other a single shape, the shape
    becomes a group holding itself, so each member of the group morphs into (a copy of) it."""
    for a, b in ((m1, m2), (m2, m1)):
        if len(a.points) == 0 and a.submobjects and len(b.points) > 0 and b.text is None and not b.submobjects:
            inner = b.copy()
            inner.updaters = []
            b.points = np.zeros((0, 3))
            b.submobjects = [inner]


def align_data(m1, m2):
    _null_point_align(m1, m2)
    _align_submobjects(m1, m2)
    _align_points(m1, m2)
    for a, b in zip(m1.submobjects, m2.submobjects):
        align_data(a, b)


class VMobject(Mobject):
    drawable = True

    def __init__(self, color=None, stroke_color=None, stroke_width=DEFAULT_STROKE_WIDTH,
                 stroke_opacity=1.0, fill_color=None, fill_opacity=0.0, **kwargs):
        super().__init__(**kwargs)
        # No colour, or the plain default white most shapes pass: follow the style's ink when one is set (else white).
        ink = getattr(config, "default_stroke_color", None) or WHITE
        base = color_to_rgb(ink if color is None or color == _ORIG_WHITE else color)
        self.stroke_rgba = np.append(color_to_rgb(stroke_color) if stroke_color is not None else base,
                                     stroke_opacity)
        self.fill_rgba = np.append(color_to_rgb(fill_color) if fill_color is not None else base, fill_opacity)
        self.stroke_width = float(stroke_width)

    def set_points(self, points):
        self.points = np.array(points, dtype=float).reshape(-1, 3)
        return self

    def set_points_as_corners(self, corners):
        corners = [_vec(c) for c in corners]
        self.points = np.vstack([_line_curve(a, b) for a, b in zip(corners, corners[1:])]) \
            if len(corners) > 1 else np.zeros((0, 3))
        return self

    def set_points_smoothly(self, anchors):
        self.points = _smooth_curves([_vec(a) for a in anchors])
        return self

    def append_points(self, pts):
        self.points = np.vstack([self.points, pts])
        return self

    def point_from_proportion(self, alpha):
        n = len(self.points) // 4
        if n == 0:
            return self.get_center()
        x = min(max(alpha, 0), 1) * n
        i = min(int(x), n - 1)
        return _bezier_point(self.points[4 * i:4 * i + 4], x - i)


class VGroup(VMobject):
    def __init__(self, *mobjects, **kwargs):
        super().__init__(**kwargs)
        self.add(*mobjects)


Group = VGroup


class VectorizedPoint(VMobject):
    def __init__(self, location=ORIGIN, **kwargs):
        super().__init__(stroke_width=0, **kwargs)
        self.points = np.array([_vec(location)])
        self.drawable = False


class Dot(VMobject):
    def __init__(self, point=ORIGIN, radius=0.08, color=WHITE, fill_opacity=1.0, **kwargs):
        super().__init__(color=color, fill_opacity=fill_opacity, stroke_width=0, **kwargs)
        self.points = _arc_points(radius, 0, TAU, 8)
        self.shift(point)


class Arc(VMobject):
    def __init__(self, radius=1.0, start_angle=0, angle=TAU / 4, arc_center=ORIGIN, color=WHITE, **kwargs):
        super().__init__(color=color, **kwargs)
        self.points = _arc_points(radius, start_angle, angle)
        self.shift(arc_center)


class Circle(VMobject):
    def __init__(self, radius=1.0, color=RED, **kwargs):
        super().__init__(color=color, **kwargs)
        self.points = _arc_points(radius, 0, TAU, 8)

    def surround(self, mob, buffer_factor=1.2):
        self.scale_to_fit_width(max(mob.get_width(), mob.get_height()) * buffer_factor)
        return self.move_to(mob)

    def point_at_angle(self, angle):
        r = self.get_width() / 2
        return self.get_center() + r * np.array([math.cos(angle), math.sin(angle), 0])


class Ellipse(Circle):
    def __init__(self, width=2, height=1, color=WHITE, **kwargs):
        super().__init__(radius=1, color=color, **kwargs)
        self.stretch(width / 2, 0).stretch(height / 2, 1)


class Annulus(VMobject):
    def __init__(self, inner_radius=1, outer_radius=2, color=WHITE, fill_opacity=1, **kwargs):
        super().__init__(color=color, fill_opacity=fill_opacity, stroke_width=0, **kwargs)
        self.points = np.vstack([_arc_points(outer_radius, 0, TAU, 8), _arc_points(inner_radius, 0, -TAU, 8)])


class Polygon(VMobject):
    def __init__(self, *vertices, color=BLUE, **kwargs):
        super().__init__(color=color, **kwargs)
        v = [_vec(p) for p in vertices]
        self.set_points_as_corners(v + [v[0]])

    def get_vertices(self):
        return self.points[::4]


class RegularPolygon(Polygon):
    def __init__(self, n=6, radius=1, start_angle=None, color=WHITE, **kwargs):
        if start_angle is None:
            start_angle = PI / 2 if n % 2 else PI / 2 - PI / n
        verts = [radius * np.array([math.cos(start_angle + TAU * i / n), math.sin(start_angle + TAU * i / n), 0])
                 for i in range(n)]
        super().__init__(*verts, color=color, **kwargs)


class Triangle(RegularPolygon):
    def __init__(self, **kwargs):
        super().__init__(n=3, **kwargs)


class Star(Polygon):
    def __init__(self, n=5, outer_radius=1, inner_radius=None, color=WHITE, **kwargs):
        if inner_radius is None:
            inner_radius = outer_radius * 0.382
        verts = []
        for i in range(2 * n):
            r = outer_radius if i % 2 == 0 else inner_radius
            a = PI / 2 + PI * i / n
            verts.append(r * np.array([math.cos(a), math.sin(a), 0]))
        super().__init__(*verts, color=color, **kwargs)


class Rectangle(Polygon):
    def __init__(self, width=4.0, height=2.0, color=WHITE, **kwargs):
        w, h = width / 2, height / 2
        super().__init__([w, h, 0], [-w, h, 0], [-w, -h, 0], [w, -h, 0], color=color, **kwargs)


def _round_corners(self, radius=0.5):
    c, w, h = self.get_center(), self.get_width(), self.get_height()
    self.points = RoundedRectangle(width=w, height=h, corner_radius=radius).points + c
    return self


Rectangle.round_corners = _round_corners


class Square(Rectangle):
    def __init__(self, side_length=2.0, **kwargs):
        super().__init__(width=side_length, height=side_length, **kwargs)


class RoundedRectangle(VMobject):
    def __init__(self, width=4.0, height=2.0, corner_radius=0.5, color=WHITE, **kwargs):
        super().__init__(color=color, **kwargs)
        w, h, r = width / 2, height / 2, min(corner_radius, width / 2, height / 2)
        pts = []
        corners = [(w - r, h - r, 0), (-w + r, h - r, PI / 2), (-w + r, -h + r, PI), (w - r, -h + r, 3 * PI / 2)]
        for i, (cx, cy, a) in enumerate(corners):
            arc = _arc_points(r, a, PI / 2, 1) + np.array([cx, cy, 0])
            pts.append(arc)
            nx, ny, _ = corners[(i + 1) % 4]
            na = corners[(i + 1) % 4][2]
            nxt = np.array([nx + r * math.cos(na), ny + r * math.sin(na), 0])
            pts.append(_line_curve(arc[-1], nxt))
        self.points = np.vstack(pts)


class Line(VMobject):
    def __init__(self, start=LEFT, end=RIGHT, buff=0, color=WHITE, **kwargs):
        super().__init__(color=color, **kwargs)
        self._set_ends(start, end, buff)

    def _set_ends(self, start, end, buff=0):
        s = start.get_center() if isinstance(start, Mobject) else _vec(start)
        e = end.get_center() if isinstance(end, Mobject) else _vec(end)
        d = e - s
        L = np.linalg.norm(d)
        if buff and L > 2 * buff:
            u = d / L
            s, e = s + u * buff, e - u * buff
        self.points = _line_curve(s, e)

    def put_start_and_end_on(self, start, end):
        self._set_ends(start, end)
        return self

    def get_length(self):
        return float(np.linalg.norm(self.points[-1] - self.points[0]))

    def get_angle(self):
        d = self.points[-1] - self.points[0]
        return math.atan2(d[1], d[0])

    def get_unit_vector(self):
        d = self.points[-1] - self.points[0]
        return d / (np.linalg.norm(d) or 1)


class DashedLine(Line):
    def __init__(self, *args, dash_length=0.1, **kwargs):
        super().__init__(*args, **kwargs)
        s, e = self.points[0], self.points[-1]
        L = np.linalg.norm(e - s)
        n = max(1, int(L / (2 * dash_length)))
        pts = []
        for i in range(n):
            a, b = i / n, (i + 0.5) / n
            pts.append(_line_curve(s + (e - s) * a, s + (e - s) * b))
        self.points = np.vstack(pts)


class ArrowTip(VMobject):
    def __init__(self, length=0.35, color=WHITE, **kwargs):
        super().__init__(color=color, fill_opacity=1, stroke_width=0, **kwargs)
        self.set_points_as_corners([[0, 0, 0], [-length, length / 2, 0], [-length, -length / 2, 0], [0, 0, 0]])


class Arrow(Line):
    def __init__(self, start=LEFT, end=RIGHT, buff=MED_SMALL_BUFF, stroke_width=6, tip_length=0.3,
                 color=WHITE, **kwargs):
        super().__init__(start, end, buff=buff, color=color, stroke_width=stroke_width, **kwargs)
        s, e = self.points[0].copy(), self.points[-1].copy()
        L = np.linalg.norm(e - s)
        tl = min(tip_length, L / 2)
        u = (e - s) / (L or 1)
        self.points = _line_curve(s, e - u * tl * 0.9)
        tip = ArrowTip(length=tl, color=color)
        tip.rotate(math.atan2(u[1], u[0]), about_point=ORIGIN).shift(e)
        tip._src = self._src
        self.add(tip)
        self.tip = tip


class Vector(Arrow):
    def __init__(self, direction=RIGHT, buff=0, **kwargs):
        super().__init__(ORIGIN, direction, buff=buff, **kwargs)


class DoubleArrow(Arrow):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        s, e = self.get_start(), self.tip.points[0]
        u = (e - s) / (np.linalg.norm(e - s) or 1)
        tip2 = self.tip.copy().rotate(PI, about_point=self.tip.points[0]).shift(s - e)
        self.points = _line_curve(s + u * 0.27, self.points[-1])
        self.add(tip2)


def _fit_ends(mob, start, end):
    """Its points turned, scaled and moved so its first point is at start and its last at end."""
    s0, e0 = mob.points[0].copy(), mob.points[-1].copy()
    v0, v1 = e0 - s0, _vec(end) - _vec(start)
    k = np.linalg.norm(v1) / (np.linalg.norm(v0) or 1)
    a = math.atan2(v1[1], v1[0]) - math.atan2(v0[1], v0[0])
    rot = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
    mob.points = _vec(start) + (mob.points - s0) @ rot.T * k
    return mob


class ArcBetweenPoints(Arc):
    """An arc from start to end turning anticlockwise through angle, as manim's does (so LEFT to RIGHT dips below;
    a negative angle bends the other way)."""

    def __init__(self, start, end, angle=TAU / 4, radius=None, **kwargs):
        if radius is not None:  # manim: the angle that radius gives over this chord
            half = np.linalg.norm(_vec(end) - _vec(start)) / 2
            angle = math.copysign(2 * math.asin(min(half / radius, 1)), angle or 1)
        super().__init__(radius=1, start_angle=-PI / 2 - angle / 2 if angle else 0, angle=angle or 1e-6, **kwargs)
        if not angle:
            self.points = _line_curve(_vec(start), _vec(end))
        else:
            self.points = self.points - self.points[0]
            _fit_ends(self, start, end)


def _tip_at(mob, end_index, length, color):
    """An arrow tip at one end of a curve, pointing the way the curve goes there."""
    pts = mob.points
    tip_pt, prev = (pts[-1], pts[-2]) if end_index else (pts[0], pts[1])
    d = tip_pt - prev
    if not np.any(d):
        d = tip_pt - (pts[-4] if end_index else pts[3])
    tip = ArrowTip(length=length, color=color)
    tip.rotate(math.atan2(d[1], d[0]), about_point=ORIGIN).shift(tip_pt)
    tip._src = mob._src
    return tip


class CurvedArrow(ArcBetweenPoints):
    def __init__(self, start_point, end_point, angle=TAU / 4, tip_length=0.3, color=WHITE, **kwargs):
        super().__init__(start_point, end_point, angle=angle, color=color, **kwargs)
        self.tip = _tip_at(self, 1, tip_length, color)
        self.add(self.tip)


class CurvedDoubleArrow(CurvedArrow):
    def __init__(self, start_point, end_point, tip_length=0.3, color=WHITE, **kwargs):
        super().__init__(start_point, end_point, tip_length=tip_length, color=color, **kwargs)
        self.start_tip = _tip_at(self, 0, tip_length, color)
        self.add(self.start_tip)


class CubicBezier(VMobject):
    def __init__(self, start_anchor, start_handle, end_handle, end_anchor, **kwargs):
        super().__init__(**kwargs)
        self.points = np.array([_vec(start_anchor), _vec(start_handle), _vec(end_handle), _vec(end_anchor)], dtype=float)


class TangentLine(Line):
    """A line touching a curve at alpha of the way along it (0 the start, 1 the end), length long."""

    def __init__(self, vmob, alpha, length=1, d_alpha=1e-6, **kwargs):
        a1, a2 = max(alpha - d_alpha, 0), min(alpha + d_alpha, 1)
        p1, p2 = vmob.point_from_proportion(a1), vmob.point_from_proportion(a2)
        u = (p2 - p1) / (np.linalg.norm(p2 - p1) or 1)
        mid = vmob.point_from_proportion(alpha)
        super().__init__(mid - u * length / 2, mid + u * length / 2, **kwargs)


class Elbow(VMobject):
    """A right-angle mark: two short sides meeting at a corner."""

    def __init__(self, width=0.2, angle=0, **kwargs):
        super().__init__(**kwargs)
        self.set_points_as_corners([UP * width, (UP + RIGHT) * width, RIGHT * width])
        self.rotate(angle, about_point=ORIGIN)


class SurroundingRectangle(Rectangle):
    def __init__(self, mobject, color=YELLOW, buff=SMALL_BUFF, **kwargs):
        super().__init__(width=mobject.get_width() + 2 * buff, height=mobject.get_height() + 2 * buff,
                         color=color, **kwargs)
        self.move_to(mobject)


class Underline(Line):
    def __init__(self, mobject, buff=SMALL_BUFF, **kwargs):
        super().__init__(LEFT, RIGHT, **kwargs)
        self.scale_to_fit_width(mobject.get_width())
        self.next_to(mobject, DOWN, buff=buff)


class BackgroundRectangle(SurroundingRectangle):
    def __init__(self, mobject, color=BLACK, fill_opacity=0.75, buff=0, **kwargs):
        super().__init__(mobject, color=color, buff=buff, fill_opacity=fill_opacity, stroke_width=0, **kwargs)


class Brace(VMobject):
    def __init__(self, mobject, direction=DOWN, buff=0.2, color=WHITE, **kwargs):
        super().__init__(color=color, fill_opacity=0, **kwargs)
        d = _vec(direction)
        horizontal = abs(d[1]) >= abs(d[0])
        lo, hi = mobject._bbox()
        if horizontal:
            w = hi[0] - lo[0]
            y = (hi[1] if d[1] > 0 else lo[1]) + np.sign(d[1] or -1) * buff
            s = np.sign(d[1] or -1)
            x0, x1, xm = lo[0], hi[0], (lo[0] + hi[0]) / 2
            q = 0.15
            anchors = [[x0, y, 0], [x0 + q, y + s * q, 0], [xm - q, y + s * q, 0], [xm, y + s * 2 * q, 0],
                       [xm + q, y + s * q, 0], [x1 - q, y + s * q, 0], [x1, y, 0]]
        else:
            x = (hi[0] if d[0] > 0 else lo[0]) + np.sign(d[0] or 1) * buff
            s = np.sign(d[0] or 1)
            y0, y1, ym = lo[1], hi[1], (lo[1] + hi[1]) / 2
            q = 0.15
            anchors = [[x, y0, 0], [x + s * q, y0 + q, 0], [x + s * q, ym - q, 0], [x + s * 2 * q, ym, 0],
                       [x + s * q, ym + q, 0], [x + s * q, y1 - q, 0], [x, y1, 0]]
        self.set_points_smoothly(anchors)
        self.direction = d

    def get_tip(self):
        return self.points[len(self.points) // 2 - 1].copy() if len(self.points) else ORIGIN

    def put_at_tip(self, mob, buff=SMALL_BUFF):
        mob.next_to(self.get_tip(), self.direction, buff=buff)
        return self


class ParametricFunction(VMobject):
    def __init__(self, function, t_range=(0, 1), color=YELLOW, **kwargs):
        super().__init__(color=color, **kwargs)
        t0, t1 = t_range[0], t_range[1]
        step = t_range[2] if len(t_range) > 2 else (t1 - t0) / 80
        n = max(2, int(round((t1 - t0) / step)) + 1)
        anchors = [_vec(function(t)) for t in np.linspace(t0, t1, n)]
        self.set_points_smoothly(anchors)


class FunctionGraph(ParametricFunction):
    def __init__(self, function, x_range=(-FRAME_X_RADIUS, FRAME_X_RADIUS), color=YELLOW, **kwargs):
        super().__init__(lambda t: [t, function(t), 0], t_range=x_range, color=color, **kwargs)


class AnnularSector(VMobject):
    def __init__(self, inner_radius=1, outer_radius=2, angle=TAU / 4, start_angle=0, fill_opacity=1, stroke_width=0,
                 color=WHITE, arc_center=ORIGIN, **kwargs):
        super().__init__(color=color, fill_opacity=fill_opacity, stroke_width=stroke_width, **kwargs)
        outer = _arc_points(outer_radius, start_angle, angle)
        inner = _arc_points(inner_radius, start_angle + angle, -angle)
        self.points = np.vstack([outer, _line_curve(outer[-1], inner[0]), inner, _line_curve(inner[-1], outer[0])])
        self.shift(arc_center)


class Sector(AnnularSector):
    def __init__(self, radius=1, outer_radius=None, inner_radius=0, **kwargs):
        super().__init__(inner_radius=inner_radius, outer_radius=radius if outer_radius is None else outer_radius,
                         **kwargs)


class Cross(VGroup):
    def __init__(self, mobject=None, stroke_color=RED, stroke_width=6, scale_factor=1.0, **kwargs):
        super().__init__(Line(UL, DR, color=stroke_color, stroke_width=stroke_width),
                         Line(UR, DL, color=stroke_color, stroke_width=stroke_width))
        if mobject is not None:
            self.stretch(max(mobject.get_width(), 1e-6) / 2, 0).stretch(max(mobject.get_height(), 1e-6) / 2, 1)
            self.move_to(mobject)
        self.scale(scale_factor)


def line_intersection(line1, line2):
    """Where two lines, each given as two points, cross."""
    (p1, p2), (p3, p4) = [[_vec(p) for p in line] for line in (line1, line2)]
    d1, d2 = p2 - p1, p4 - p3
    den = d1[0] * d2[1] - d1[1] * d2[0]
    if abs(den) < 1e-12:
        raise ValueError("The lines are parallel, so they never cross.")
    t = ((p3[0] - p1[0]) * d2[1] - (p3[1] - p1[1]) * d2[0]) / den
    return p1 + t * d1


class Angle(VMobject):
    """The arc between two lines, from line1 round to line2 (counterclockwise, unless other_angle=True)."""

    def __init__(self, line1, line2, radius=None, quadrant=(1, 1), other_angle=False, dot=False, dot_radius=None,
                 dot_distance=0.55, dot_color=WHITE, elbow=False, color=WHITE, **kwargs):
        super().__init__(color=color, **kwargs)
        inter = line_intersection([line1.get_start(), line1.get_end()], [line2.get_start(), line2.get_end()])
        if radius is None:
            dist1 = np.linalg.norm((line1.get_end() if quadrant[0] == 1 else line1.get_start()) - inter)
            dist2 = np.linalg.norm((line2.get_end() if quadrant[1] == 1 else line2.get_start()) - inter)
            radius = 0.4 if min(dist1, dist2) > 0.6 else (2 / 3) * min(dist1, dist2)
        u1 = line1.get_unit_vector() * quadrant[0]
        u2 = line2.get_unit_vector() * quadrant[1]
        a1, a2 = math.atan2(u1[1], u1[0]), math.atan2(u2[1], u2[0])
        if elbow:
            self.set_points_as_corners([inter + u1 * radius, inter + (u1 + u2) * radius, inter + u2 * radius])
            self.angle_value = PI / 2
        else:
            sweep = (a2 - a1) % TAU
            if other_angle:
                sweep -= TAU
            self.points = _arc_points(radius, a1, sweep) + inter
            self.angle_value = sweep
            if dot:
                mid = a1 + sweep / 2
                r = radius / 10 if dot_radius is None else dot_radius
                self.add(Dot(inter + dot_distance * radius * np.array([math.cos(mid), math.sin(mid), 0]), radius=r,
                             color=dot_color))

    def get_value(self, degrees=False):
        return self.angle_value / DEGREES if degrees else self.angle_value


class RightAngle(Angle):
    def __init__(self, line1, line2, length=None, **kwargs):
        super().__init__(line1, line2, radius=length, elbow=True, **kwargs)


class TracedPath(VMobject):
    """The path a moving point leaves behind: TracedPath(dot.get_center). With dissipating_time, only the last that
    many seconds of it."""

    def __init__(self, traced_point_func, stroke_width=2, stroke_color=WHITE, dissipating_time=None, **kwargs):
        super().__init__(stroke_color=stroke_color, stroke_width=stroke_width, **kwargs)
        self.traced_point_func = traced_point_func
        self.dissipating_time = dissipating_time
        self._trail = [(0.0, _vec(traced_point_func()))]
        self._clock = 0.0
        self.add_updater(lambda m, dt: m._trace(dt))

    def _trace(self, dt):
        self._clock += dt
        p = _vec(self.traced_point_func())
        if np.linalg.norm(p - self._trail[-1][1]) > 1e-6:
            self._trail.append((self._clock, p))
        if self.dissipating_time:
            self._trail = [(t, q) for t, q in self._trail if self._clock - t <= self.dissipating_time] or self._trail[-1:]
        if len(self._trail) > 1:
            self.set_points_as_corners([q for _, q in self._trail])
        else:
            self.points = np.zeros((0, 3))


# --- text ------------------------------------------------------------------

_NARROW = set("iljtfI.,:;'!|() ")
_WIDE = set("mwMW@%")


def _text_width(s, em, font):
    if font == 2:
        return 0.6 * em * len(s)
    w = 0.0
    for ch in s:
        w += 0.3 if ch in _NARROW else 0.85 if ch in _WIDE else 0.5 if ch.islower() else 0.65
    return w * em


class Text(Mobject):
    drawable = True

    def __init__(self, text, font_size=DEFAULT_FONT_SIZE, color=_UNSET, font="", weight=None, **kwargs):
        super().__init__(**kwargs)
        color = _resolve_text_color(color)
        self.text = str(text)
        self.font = self._font_kind()
        self.fill_rgba = np.append(color_to_rgb(color), 1.0)
        self.stroke_rgba = np.append(color_to_rgb(color), 0.0)
        self.stroke_width = 0.0
        self.font_size = font_size
        self._set_box(font_size)

    def _font_kind(self):
        return 0

    def _set_box(self, font_size):
        em = font_size / DEFAULT_FONT_SIZE * 0.72
        lines = self.text.split("\n") or [""]
        w = max(_text_width(l, em, self.font) for l in lines) or em * 0.3
        h = em * (1 + 1.25 * (len(lines) - 1))
        self.points = np.array([[-w / 2, h / 2, 0], [w / 2, h / 2, 0], [w / 2, -h / 2, 0], [-w / 2, -h / 2, 0]])

    def set_text(self, text):
        c = self.get_center()
        h = self.get_height()
        self.text = str(text)
        self._set_box(self.font_size)
        if self.get_height():
            self.scale(h / self.get_height())
        return self.move_to(c)

    def set_color(self, color=None, family=True):
        super().set_color(color, family)
        return self


Paragraph = Text
MarkupText = Text


class Code(Text):
    def __init__(self, code_string="", **kwargs):
        kwargs.setdefault("font_size", 28)
        super().__init__(code_string, **kwargs)

    def _font_kind(self):
        return 2


_TEX = {
    r"\alpha": "α", r"\beta": "β", r"\gamma": "γ", r"\delta": "δ", r"\epsilon": "ε", r"\theta": "θ",
    r"\lambda": "λ", r"\mu": "μ", r"\pi": "π", r"\sigma": "σ", r"\phi": "φ", r"\omega": "ω",
    r"\Delta": "Δ", r"\Sigma": "Σ", r"\Omega": "Ω", r"\Pi": "Π", r"\infty": "∞", r"\cdot": "·",
    r"\times": "×", r"\div": "÷", r"\pm": "±", r"\leq": "≤", r"\geq": "≥", r"\neq": "≠",
    r"\approx": "≈", r"\sum": "Σ", r"\int": "∫", r"\partial": "∂", r"\nabla": "∇", r"\to": "→",
    r"\rightarrow": "→", r"\leftarrow": "←", r"\Rightarrow": "⇒", r"\in": "∈", r"\forall": "∀",
    r"\exists": "∃", r"\sqrt": "√", r"\quad": "  ", r"\,": " ", r"\left": "", r"\right": "",
    r"\mathbb{R}": "ℝ", r"\mathbb{N}": "ℕ", r"\mathbb{Z}": "ℤ", r"\ldots": "…", r"\dots": "…",
}
_SUP = str.maketrans("0123456789+-=()nix", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱˣ")
_SUB = str.maketrans("0123456789+-=()aeiox", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑᵢₒₓ")


def _tex_to_unicode(s):
    import re
    s = re.sub(r"\\frac\{([^{}]*)\}\{([^{}]*)\}", r"(\1)/(\2)", s)
    for k in sorted(_TEX, key=len, reverse=True):
        s = s.replace(k, _TEX[k])
    s = re.sub(r"\^\{([^{}]*)\}", lambda m: m.group(1).translate(_SUP), s)
    s = re.sub(r"\^(.)", lambda m: m.group(1).translate(_SUP), s)
    s = re.sub(r"_\{([^{}]*)\}", lambda m: m.group(1).translate(_SUB), s)
    s = re.sub(r"_(.)", lambda m: m.group(1).translate(_SUB), s)
    s = re.sub(r"\\text\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"\\[a-zA-Z]+", "", s)
    return s.replace("{", "").replace("}", "")


# LaTeX and text as outlines. The host hands manim a function that lays TeX out: in the browser the Python worker's
# (MathJax, vendor/javascript/tex_paths.js), in the checkers node's (script/tex/node_tex.py). It takes TeX and returns
# JSON: the glyphs and rules in reading order, each a flat list of cubic béziers in ems with y up, or {"error": why}.
# Without one, equations fall back to plain text with Unicode symbols, which is all they used to be.
_tex_renderer = None
_tex_cache = {}


def _set_tex_renderer(fn):
    global _tex_renderer
    _tex_renderer = fn
    _tex_cache.clear()


class _NoGlyph(Exception):
    """The TeX is fine but the font has no outline for one of its characters."""


def _tex_shapes(tex):
    """The shapes of a TeX expression as (n, 3) point arrays, or None when there's nothing to lay TeX out with.
    Raises ValueError with TeX's own message when the expression is wrong."""
    if _tex_renderer is None:
        return None
    if tex not in _tex_cache:
        try:
            out = json.loads(str(_tex_renderer(tex)))
        except Exception as e:  # the renderer itself broke: carry on as if there were none
            out = {"error": f"no glyph ({e})"}
        if isinstance(out, dict):
            _tex_cache[tex] = out["error"]
        else:
            _tex_cache[tex] = [np.column_stack([np.array(flat, dtype=float).reshape(-1, 2), np.zeros(len(flat) // 2)])
                               for flat in out]
        if len(_tex_cache) > 2000:
            _tex_cache.pop(next(iter(_tex_cache)))
    got = _tex_cache[tex]
    if isinstance(got, str):
        raise _NoGlyph(got) if got.startswith("no glyph") else ValueError(f"LaTeX error: {got}, in: {tex}")  # as written (a repr doubled every backslash)
    return got


def _glyph(points, rgb, opacity=1.0):
    g = VMobject(stroke_width=0, fill_opacity=opacity)
    g.fill_rgba[:3] = rgb
    g.stroke_rgba[:3] = rgb
    g.points = points
    return g


_TEXT_ESCAPES = {"\\": r"\backslash ", "{": r"\{", "}": r"\}", "$": r"\$", "&": r"\&", "#": r"\#", "%": r"\%", "_": r"\_",
                 "^": r"\hat{}", "~": r"\sim "}


def _text_as_tex(line):
    return r"\text{" + "".join(_TEXT_ESCAPES.get(ch, ch) for ch in line) + "}"


def _outline_text(mob):
    """Turns a piece of text (drawn by the page, in its own font) into a group of glyph outlines the same size and in
    the same place, so it can morph like any other shape. Returns False, changing nothing, if it can't."""
    if mob.text is None or len(mob.points) != 4:
        return False
    lines = mob.text.split("\n")
    try:
        shapes = [_tex_shapes(_text_as_tex(line)) if line.strip() else [] for line in lines]
    except (ValueError, _NoGlyph):
        return False
    if any(sh is None for sh in shapes) or not any(shapes):
        return False
    ul, ur, dl = mob.points[0], mob.points[1], mob.points[3]
    right, down = ur - ul, dl - ul
    h = np.linalg.norm(down)
    w = np.linalg.norm(right)
    if h < 1e-9 or w < 1e-9:
        return False
    em = 1 / (1 + 1.25 * (len(lines) - 1))  # of the box's height
    widths = [max((sh[:, 0].max() for sh in line), default=0) - min((sh[:, 0].min() for sh in line), default=0)
              for line in shapes]
    widest = max(widths) or 1
    glyphs = []
    for i, (line, width) in enumerate(zip(shapes, widths)):
        if not line:
            continue
        x0 = min(sh[:, 0].min() for sh in line)
        middle = em / 2 + i * em * 1.25  # down from the top, as the page centres each line
        for sh in line:
            # across: centred, and stretched so the widest line fills the box; down: an em is a line's height
            u = 0.5 + (sh[:, 0] - x0 - width / 2) / widest
            v = middle - (sh[:, 1] - 0.25) * em
            glyphs.append(_glyph(ul + np.outer(u, right) + np.outer(v, down), mob.fill_rgba[:3], mob.fill_rgba[3]))
    for g in glyphs:
        g._src = mob._src
    mob.text = None
    mob.drawable = False
    mob.points = np.zeros((0, 3))
    mob.submobjects = glyphs
    return True


def _same_text(m1, m2):
    """Whether two mobjects hold the same text in the same places, so one can move to the other as it is."""
    f1, f2 = m1.get_family(), m2.get_family()
    return len(f1) == len(f2) and all(a.text == b.text for a, b in zip(f1, f2))


def _outline_for_morph(m1, m2):
    """Before one mobject morphs into another: any text that's about to change shape becomes outlines."""
    if _tex_renderer is None or _same_text(m1, m2):
        return
    for m in m1.get_family() + m2.get_family():
        if m.text is not None:
            _outline_text(m)


class MathTex(Text):
    """An equation in LaTeX's maths mode. Each string you pass is a part: eq[0] is the first, and eq[0][0] its first
    glyph, as in manim. tex_to_color_map and substrings_to_isolate split strings into more parts."""
    _text_mode = False

    def __init__(self, *tex_strings, font_size=DEFAULT_FONT_SIZE, color=_UNSET, arg_separator=" ",
                 substrings_to_isolate=None, tex_to_color_map=None, **kwargs):
        color = _resolve_text_color(color)
        isolate = list(substrings_to_isolate or []) + list(tex_to_color_map or {})
        self.tex_strings = self._break_up([str(t) for t in tex_strings], isolate)
        self.arg_separator = arg_separator
        self.tex_string = arg_separator.join(self.tex_strings)
        plain = _tex_to_unicode(self.tex_string.replace("$", "") if self._text_mode else self.tex_string)
        super().__init__(plain, font_size=font_size, color=color, **kwargs)
        try:
            whole = _tex_shapes(self._tex(self.tex_string))
        except _NoGlyph:
            whole = None
        if whole is None:
            return
        em = font_size / DEFAULT_FONT_SIZE * 0.72
        rgb = color_to_rgb(color)
        glyphs = [_glyph(sh * em, rgb) for sh in whole]
        parts, at = [], 0
        for i, part in enumerate(self.tex_strings):
            last = i == len(self.tex_strings) - 1
            try:
                count = len(glyphs) - at if last else len(_tex_shapes(self._tex(part)) or [])
            except (ValueError, _NoGlyph):  # a part that isn't TeX on its own, like half of a \frac: no glyphs of its own
                count = 0
            group = VGroup(*glyphs[at:at + count])
            group.tex_string = part
            parts.append(group)
            at += count
        self.text = None
        self.drawable = False
        self.points = np.zeros((0, 3))
        self.submobjects = parts
        self.center()
        if tex_to_color_map:
            self.set_color_by_tex_to_color_map(tex_to_color_map)

    def _font_kind(self):
        return 1

    def _tex(self, source):
        return source

    @staticmethod
    def _break_up(strings, isolate):
        if not isolate:
            return strings
        import re
        pattern = "(" + "|".join(re.escape(t) for t in sorted(isolate, key=len, reverse=True)) + ")"
        return [piece for s in strings for piece in re.split(pattern, s) if piece.strip()]

    def get_parts_by_tex(self, tex, substring=True, case_sensitive=True):
        def matches(part):
            a, b = (tex, part.tex_string) if case_sensitive else (tex.lower(), part.tex_string.lower())
            return a in b if substring else a == b
        return VGroup(*[p for p in self.submobjects if hasattr(p, "tex_string") and matches(p)])

    def get_part_by_tex(self, tex, **kwargs):
        parts = self.get_parts_by_tex(tex, **kwargs)
        return parts[0] if len(parts) else None

    def set_color_by_tex(self, tex, color, **kwargs):
        if self.text is not None:
            return self
        for part in self.get_parts_by_tex(tex, **kwargs):
            part.set_color(color)
        return self

    def set_color_by_tex_to_color_map(self, tex_to_color_map, **kwargs):
        for tex, color in tex_to_color_map.items():
            self.set_color_by_tex(tex, color, **kwargs)
        return self


class Tex(MathTex):
    """Text set by LaTeX, with maths between $ signs."""
    _text_mode = True

    def _font_kind(self):
        return 0

    def _tex(self, source):
        pieces = source.split("$")
        return "".join(piece if i % 2 else (r"\text{" + piece + "}" if piece else "") for i, piece in enumerate(pieces))


SingleStringMathTex = MathTex


class LabeledDot(Dot):
    """A dot with a label inside it (the dot's made big enough to hold it)."""

    def __init__(self, label, radius=None, **kwargs):
        lab = label if isinstance(label, Mobject) else MathTex(str(label), color=BLACK)
        if radius is None:
            radius = 0.1 + max(lab.get_width(), lab.get_height()) / 2
        super().__init__(radius=radius, **kwargs)
        lab.move_to(self.get_center())
        self.label = lab
        self.add(lab)


class Title(Tex):
    """Text at the top of the frame, underlined."""

    def __init__(self, *text_parts, include_underline=True, match_underline_width_to_text=False,
                 underline_buff=MED_SMALL_BUFF, **kwargs):
        super().__init__(*text_parts, **kwargs)
        self.to_edge(UP)
        if include_underline:
            width = self.get_width() if match_underline_width_to_text else FRAME_WIDTH - 2
            line = Line(LEFT, RIGHT).scale_to_fit_width(width).next_to(self, DOWN, buff=underline_buff)
            line._src = self._src
            self.underline = line
            self.add(line)


class BulletedList(VGroup):
    """Items under one another, each after a bullet; list[i] is the i-th item."""

    def __init__(self, *items, buff=MED_LARGE_BUFF, dot_scale_factor=2, font_size=DEFAULT_FONT_SIZE, **kwargs):
        lines = [Tex(r"$\bullet$ " + str(item), font_size=font_size, **kwargs) for item in items]
        for line in lines:
            line._src = _made_line()
        super().__init__(*lines)
        self.arrange(DOWN, aligned_edge=LEFT, buff=buff)

    def fade_all_but(self, index_or_string, opacity=0.5):
        keep = index_or_string if isinstance(index_or_string, int) else \
            next(i for i, m in enumerate(self.submobjects) if str(index_or_string) in m.tex_string)
        for i, part in enumerate(self.submobjects):
            part.set_opacity(1 if i == keep else opacity)
        return self


class DecimalNumber(Text):
    def __init__(self, number=0, num_decimal_places=2, include_sign=False, unit=None, **kwargs):
        self.num_decimal_places = num_decimal_places
        self.include_sign = include_sign
        self.unit = unit or ""
        self.number = number
        super().__init__(self._fmt(number), **kwargs)

    def _fmt(self, x):
        s = f"{x:+.{self.num_decimal_places}f}" if self.include_sign else f"{x:.{self.num_decimal_places}f}"
        return s + self.unit

    def set_value(self, x):
        self.number = x
        return self.set_text(self._fmt(x))

    def get_value(self):
        return self.number


class Integer(DecimalNumber):
    def __init__(self, number=0, **kwargs):
        super().__init__(number, num_decimal_places=0, **kwargs)


class Variable(VGroup):
    def __init__(self, var, label, num_decimal_places=2, **kwargs):
        super().__init__()
        self.label = label if isinstance(label, Mobject) else MathTex(label)
        self.tracker = ValueTracker(var)
        self.value = DecimalNumber(var, num_decimal_places=num_decimal_places)
        eq = MathTex("=")
        self.add(self.label, eq, self.value)
        self.arrange(RIGHT, buff=0.2)
        self.value.add_updater(lambda v: v.set_value(self.tracker.get_value()))


# --- trackers ----------------------------------------------------------------

class ValueTracker(Mobject):
    def __init__(self, value=0, **kwargs):
        super().__init__()
        self.points = np.array([[float(value), 0.0, 0.0]])

    def get_value(self):
        return float(self.points[0, 0])

    def set_value(self, value):
        self.points = np.array([[float(value), 0.0, 0.0]])
        return self

    def increment_value(self, d):
        return self.set_value(self.get_value() + d)

    def get_center(self):
        return ORIGIN.copy()

    def __iadd__(self, d):
        return self.increment_value(d)

    def __isub__(self, d):
        return self.increment_value(-d)


def always_shift(mobject, direction=RIGHT, rate=0.1):
    """Moving that way all the time, rate units a second."""
    d = _vec(direction)
    return mobject.add_updater(lambda m, dt: m.shift(d * rate * dt))


def always_rotate(mobject, rate=20 * DEGREES, **kwargs):
    """Turning all the time, rate radians a second (about its centre, unless about_point is given)."""
    return mobject.add_updater(lambda m, dt: m.rotate(rate * dt, **kwargs))


def always_redraw(func):
    mob = func()
    mob.add_updater(lambda m: m.become(func()))
    return mob


# --- coordinate systems ------------------------------------------------------

class Axes(VGroup):
    def __init__(self, x_range=(-6, 6, 1), y_range=(-4, 4, 1), x_length=11, y_length=6, tips=True,
                 axis_config=None, x_axis_config=None, y_axis_config=None, color=LIGHT_GRAY, **kwargs):
        super().__init__()
        self.x_range = list(x_range) + [1] * (3 - len(x_range))
        self.y_range = list(y_range) + [1] * (3 - len(y_range))
        self.x_length, self.y_length = x_length, y_length
        xmin, xmax, xs = self.x_range
        ymin, ymax, ys = self.y_range
        x0 = min(max(0, xmin), xmax)
        y0 = min(max(0, ymin), ymax)
        Cls = Arrow if tips else Line
        extra = dict(buff=0, stroke_width=2, tip_length=0.2) if tips else dict(stroke_width=2)
        self.x_axis = Cls(self.c2p(xmin, y0), self.c2p(xmax, y0), color=color, **extra)
        self.y_axis = Cls(self.c2p(x0, ymin), self.c2p(x0, ymax), color=color, **extra)
        ticks = VGroup()
        t = 0.08
        for x in np.arange(xmin, xmax + 1e-9, xs):
            if abs(x - x0) > 1e-9 and x < xmax - 1e-9:
                p = self.c2p(x, y0)
                ticks.add(Line(p + DOWN * t, p + UP * t, stroke_width=2, color=color))
        for y in np.arange(ymin, ymax + 1e-9, ys):
            if abs(y - y0) > 1e-9 and y < ymax - 1e-9:
                p = self.c2p(x0, y)
                ticks.add(Line(p + LEFT * t, p + RIGHT * t, stroke_width=2, color=color))
        self.ticks = ticks
        self.add(self.x_axis, self.y_axis, ticks)

    def c2p(self, x, y=0, z=0):
        if hasattr(x, "__len__"):
            x, y = x[0], x[1]
        xmin, xmax, _ = self.x_range
        ymin, ymax, _ = self.y_range
        px = (x - xmin) / (xmax - xmin) * self.x_length - self.x_length / 2
        py = (y - ymin) / (ymax - ymin) * self.y_length - self.y_length / 2
        origin = self.points[0] if False else self._offset()
        return np.array([px, py, 0.0]) + origin

    def _offset(self):
        return getattr(self, "_shift_acc", np.zeros(3))

    def shift(self, *vectors):
        super().shift(*vectors)
        self._shift_acc = self._offset() + sum((_vec(v) for v in vectors), np.zeros(3))
        return self

    coords_to_point = c2p

    def p2c(self, point):
        p = _vec(point) - self._offset()
        xmin, xmax, _ = self.x_range
        ymin, ymax, _ = self.y_range
        x = (p[0] + self.x_length / 2) / self.x_length * (xmax - xmin) + xmin
        y = (p[1] + self.y_length / 2) / self.y_length * (ymax - ymin) + ymin
        return x, y

    point_to_coords = p2c

    def i2gp(self, x, graph):
        return self.c2p(x, graph.underlying_function(x))

    input_to_graph_point = i2gp

    def plot(self, function, x_range=None, color=YELLOW, **kwargs):
        xr = list(x_range or self.x_range[:2])
        if len(xr) < 3:
            xr.append((xr[1] - xr[0]) / 100)
        g = ParametricFunction(lambda t: self.c2p(t, function(t)), t_range=xr, color=color, **kwargs)
        g.underlying_function = function
        return g

    get_graph = plot

    def get_graph_label(self, graph, label="f(x)", x_val=None, direction=RIGHT, buff=MED_SMALL_BUFF, color=None,
                        dot=False, dot_config=None):
        """A label by a plotted graph, at its right end (or at x_val), in the graph's colour."""
        tex = label if isinstance(label, Mobject) else MathTex(label, color=color or graph.get_color())
        if color is not None and isinstance(label, Mobject):
            tex.set_color(color)
        x = self.x_range[1] if x_val is None else x_val
        point = self.c2p(x, graph.underlying_function(x))
        tex.next_to(point, direction, buff=buff)
        if dot:
            tex.add(Dot(point, **(dot_config or {})))
        return tex

    def get_axis_labels(self, x_label="x", y_label="y"):
        xl = (x_label if isinstance(x_label, Mobject) else MathTex(x_label, font_size=32))
        yl = (y_label if isinstance(y_label, Mobject) else MathTex(y_label, font_size=32))
        xl.next_to(self.x_axis.get_end(), DR, buff=0.1)
        yl.next_to(self.y_axis.get_end(), UL, buff=0.1)
        return VGroup(xl, yl)

    def get_riemann_rectangles(self, graph, x_range=None, dx=0.1, input_sample_type="left", stroke_width=1,
                               stroke_color=BLACK, fill_opacity=1, color=(BLUE, GREEN), **kwargs):
        x0, x1 = (x_range or self.x_range)[:2]
        colors = list(color) if isinstance(color, (list, tuple)) else [color]
        xs = np.arange(x0, x1 - 1e-9, dx)
        shades = color_gradient(colors, len(xs)) if len(colors) > 1 else colors * len(xs)
        rects = VGroup()
        for x, shade in zip(xs, shades):
            right = min(x + dx, x1)
            sample = {"left": x, "right": right, "center": (x + right) / 2}.get(input_sample_type)
            if sample is None:
                raise ValueError("input_sample_type is 'left', 'right' or 'center'")
            y = graph.underlying_function(sample)
            rect = Polygon(self.c2p(x, 0), self.c2p(x, y), self.c2p(right, y), self.c2p(right, 0), color=shade,
                           fill_opacity=fill_opacity, stroke_width=stroke_width)
            rect.set_stroke(stroke_color)
            rects.add(rect)
        return rects

    def get_area(self, graph, x_range=None, color=BLUE, opacity=0.3, **kwargs):
        x0, x1 = x_range or self.x_range[:2]
        xs = np.linspace(x0, x1, 60)
        pts = [self.c2p(x, 0) for x in [x0]] + [self.c2p(x, graph.underlying_function(x)) for x in xs] + \
              [self.c2p(x1, 0)]
        return Polygon(*pts, color=color, fill_opacity=opacity, stroke_width=0)


class NumberPlane(Axes):
    def __init__(self, x_range=(-FRAME_X_RADIUS, FRAME_X_RADIUS, 1), y_range=(-FRAME_Y_RADIUS, FRAME_Y_RADIUS, 1),
                 x_length=None, y_length=None, **kwargs):
        x_length = x_length or (x_range[1] - x_range[0])
        y_length = y_length or (y_range[1] - y_range[0])
        super().__init__(x_range, y_range, x_length, y_length, tips=False, color=WHITE, **kwargs)
        self.remove(self.ticks)
        grid = VGroup()
        xmin, xmax, xs = self.x_range
        ymin, ymax, ys = self.y_range
        for x in np.arange(math.ceil(xmin / xs) * xs, xmax + 1e-9, xs):
            grid.add(Line(self.c2p(x, ymin), self.c2p(x, ymax), color=BLUE_D, stroke_width=2))
        for y in np.arange(math.ceil(ymin / ys) * ys, ymax + 1e-9, ys):
            grid.add(Line(self.c2p(xmin, y), self.c2p(xmax, y), color=BLUE_D, stroke_width=2))
        self.background_lines = grid
        self.submobjects.insert(0, grid)


class ArrowVectorField(VGroup):
    """manim's ArrowVectorField: an arrow at each point of a grid, pointing where func(point) says, longer and warmer
    (blue → teal → yellow) where the field is stronger. The story onboarding's opening scene is one of these."""

    def __init__(self, func, x_range=(-7, 7, 0.5), y_range=(-4, 4, 0.5), colors=(BLUE, TEAL, YELLOW_D),
                 max_length=0.4, stroke_width=3, **kwargs):
        super().__init__(**kwargs)
        self.func = func
        xmin, xmax, xs = x_range
        ymin, ymax, ys = y_range
        for x in np.arange(xmin + xs / 2, xmax, xs):
            for y in np.arange(ymin + ys / 2, ymax, ys):
                p = np.array([x, y, 0.0])
                v = np.array(func(p), dtype=float)[:3]
                v = np.pad(v, (0, 3 - len(v)))
                mag = float(np.linalg.norm(v))
                if mag < 1e-6:
                    continue
                length = max_length * (1 - math.exp(-1.5 * mag))
                k = min(1.0, mag / 1.45) * (len(colors) - 1)
                i = min(int(k), len(colors) - 2)
                color = interpolate_color(colors[i], colors[i + 1], k - i)
                d = v / mag * length
                self.add(Arrow(p - d / 2, p + d / 2, buff=0, stroke_width=stroke_width, tip_length=0.12, color=color))


class NumberLine(Line):
    def __init__(self, x_range=(-8, 8, 1), length=None, include_numbers=False, color=LIGHT_GRAY, **kwargs):
        xmin, xmax = x_range[0], x_range[1]
        step = x_range[2] if len(x_range) > 2 else 1
        length = length or (xmax - xmin)
        self.x_min, self.x_max, self.length = xmin, xmax, length
        super().__init__(LEFT * length / 2, RIGHT * length / 2, color=color, stroke_width=2, **kwargs)
        for x in np.arange(xmin, xmax + 1e-9, step):
            p = self.n2p(x)
            self.add(Line(p + DOWN * 0.1, p + UP * 0.1, stroke_width=2, color=color))
            if include_numbers:
                self.add(MathTex(f"{x:g}", font_size=28).next_to(p, DOWN, buff=0.2))

    def n2p(self, x):
        a, b = self.points[0], self.points[-1]
        return a + (b - a) * (x - self.x_min) / (self.x_max - self.x_min)

    number_to_point = n2p


# --- tables -------------------------------------------------------------------

class Table(VGroup):
    """A grid of entries with lines between them. Rows and columns count from 1, as in manim: get_cell((1, 2)) is
    the first row's second cell, and the labels' row and column count too."""

    def __init__(self, table, row_labels=None, col_labels=None, top_left_entry=None, v_buff=0.8, h_buff=1.3,
                 include_outer_lines=False, element_to_mobject=None, element_to_mobject_config=None, line_config=None,
                 **kwargs):
        super().__init__()
        make = element_to_mobject or self._entry
        config = element_to_mobject_config or {}
        rows = [[e if isinstance(e, Mobject) else make(e, **config) for e in row] for row in table]
        if row_labels is not None:
            rows = [[label] + row for label, row in zip(row_labels, rows)]
        if col_labels is not None:
            head = list(col_labels)
            if row_labels is not None:
                head = [top_left_entry if top_left_entry is not None else VectorizedPoint()] + head
            rows = [head] + rows
        self.row_labels, self.col_labels, self.top_left_entry = row_labels, col_labels, top_left_entry
        self.mob_table = rows
        self.v_buff, self.h_buff = v_buff, h_buff
        widths = [max(row[c].get_width() for row in rows) for c in range(len(rows[0]))]
        heights = [max(m.get_height() for m in row) for row in rows]
        self._xs = np.concatenate([[0], np.cumsum([w + h_buff for w in widths])])
        self._ys = -np.concatenate([[0], np.cumsum([h + v_buff for h in heights])])
        self.elements = VGroup()
        for r, row in enumerate(rows):
            for c, m in enumerate(row):
                m.move_to([(self._xs[c] + self._xs[c + 1]) / 2, (self._ys[r] + self._ys[r + 1]) / 2, 0])
                self.elements.add(m)
        line = dict(stroke_width=2, color=WHITE, **(line_config or {}))
        inner = slice(None) if include_outer_lines else slice(1, -1)
        self.horizontal_lines = VGroup(*[Line([self._xs[0], y, 0], [self._xs[-1], y, 0], **line) for y in self._ys[inner]])
        self.vertical_lines = VGroup(*[Line([x, self._ys[0], 0], [x, self._ys[-1], 0], **line) for x in self._xs[inner]])
        # Where the cells' corners are, as points that move with the table, so get_cell still fits after a scale or shift
        self._corners = VGroup(*[VectorizedPoint([x, y, 0]) for y in self._ys for x in self._xs])
        self.add(self.elements, self.horizontal_lines, self.vertical_lines, self._corners)
        self.center()

    @staticmethod
    def _entry(value, **config):
        return Text(str(value), **{"font_size": 36, **config})

    def get_rows(self):
        return VGroup(*[VGroup(*row) for row in self.mob_table])

    def get_columns(self):
        return VGroup(*[VGroup(*[row[c] for row in self.mob_table]) for c in range(len(self.mob_table[0]))])

    def get_entries(self, pos=None):
        return self.elements if pos is None else self.mob_table[pos[0] - 1][pos[1] - 1]

    def get_entries_without_labels(self, pos=None):
        r0, c0 = int(self.col_labels is not None), int(self.row_labels is not None)
        if pos is not None:
            return self.mob_table[pos[0] - 1 + r0][pos[1] - 1 + c0]
        return VGroup(*[m for row in self.mob_table[r0:] for m in row[c0:]])

    def get_row_labels(self):
        return VGroup(*self.row_labels) if self.row_labels is not None else VGroup()

    def get_col_labels(self):
        return VGroup(*self.col_labels) if self.col_labels is not None else VGroup()

    def get_horizontal_lines(self):
        return self.horizontal_lines

    def get_vertical_lines(self):
        return self.vertical_lines

    def get_cell(self, pos=(1, 1), **kwargs):
        r, c = pos[0] - 1, pos[1] - 1
        n = len(self._xs)
        corner = lambda i, j: self._corners[i * n + j].points[0]
        return Polygon(corner(r, c), corner(r, c + 1), corner(r + 1, c + 1), corner(r + 1, c),
                       **{"color": WHITE, "stroke_width": 2, **kwargs})

    def get_highlighted_cell(self, pos=(1, 1), color=YELLOW, **kwargs):
        return self.get_cell(pos, color=color, fill_opacity=0.5, stroke_width=0, **kwargs)

    def add_highlighted_cell(self, pos=(1, 1), color=YELLOW, **kwargs):
        cell = self.get_highlighted_cell(pos, color=color, **kwargs)
        self.submobjects.insert(0, cell)
        return self

    def set_column_colors(self, *colors):
        for column, color in zip(self.get_columns(), colors):
            column.set_color(color)
        return self

    def set_row_colors(self, *colors):
        for row, color in zip(self.get_rows(), colors):
            row.set_color(color)
        return self

    def create(self, lag_ratio=1, **kwargs):
        return AnimationGroup(Create(VGroup(self.vertical_lines, self.horizontal_lines)), Write(self.elements),
                              lag_ratio=lag_ratio)


class MathTable(Table):
    @staticmethod
    def _entry(value, **config):
        return MathTex(str(value), **{"font_size": 36, **config})


class IntegerTable(Table):
    @staticmethod
    def _entry(value, **config):
        return Integer(value, **{"font_size": 36, **config})


class DecimalTable(Table):
    @staticmethod
    def _entry(value, **config):
        return DecimalNumber(value, **{"font_size": 36, "num_decimal_places": 1, **config})


# ---------------------------------------------------------------------------
# Animations
# ---------------------------------------------------------------------------

class Animation:
    introducer = False
    remover = False

    def __init__(self, mobject=None, run_time=1.0, rate_func=smooth, lag_ratio=0.0, **kwargs):
        _kwarg_typos(type(self), kwargs)  # Create(c, run_tim=2): stopped, not a second-long Create
        self.mobject = mobject
        self.run_time = run_time
        self.rate_func = rate_func
        self.lag_ratio = lag_ratio
        self.suspend_updating = kwargs.get("suspend_mobject_updating", True)
        if "introducer" in kwargs:
            self.introducer = bool(kwargs["introducer"])
        if "remover" in kwargs:
            self.remover = bool(kwargs["remover"])

    def begin(self):
        self.starting_mobject = self.mobject.copy()

    def finish(self, scene):
        self.interpolate(1.0)

    def clean_up(self, scene):
        if self.remover:
            scene.remove(self.mobject)

    def get_all_mobjects(self):
        return [self.mobject]

    def interpolate(self, alpha):
        self.interpolate_mobject(self.rate_func(min(max(alpha, 0), 1)))

    def interpolate_mobject(self, alpha):
        fams = [self.mobject.get_family(), self.starting_mobject.get_family()]
        n = len(fams[0])
        for i, (m, s) in enumerate(zip(*fams)):
            self.interpolate_submobject(m, s, self._sub_alpha(alpha, i, n))

    def interpolate_submobject(self, m, s, alpha):
        pass

    def _sub_alpha(self, alpha, i, n):
        if not self.lag_ratio:
            return alpha
        full = (n - 1) * self.lag_ratio + 1
        return min(max(alpha * full - i * self.lag_ratio, 0), 1)

    def label(self):
        return type(self).__name__

    def clip_kind(self):
        if self.introducer and not self.remover:
            return "appear"
        if self.remover and not self.introducer:
            return "depart"
        return "animate"


class Wait(Animation):
    def __init__(self, run_time=1, **kwargs):
        super().__init__(None, run_time=run_time, rate_func=linear)

    def begin(self):
        pass

    def interpolate(self, alpha):
        pass

    def finish(self, scene):
        pass

    def clean_up(self, scene):
        pass

    def get_all_mobjects(self):
        return []


class ShowPartial(Animation):
    introducer = True

    def interpolate_submobject(self, m, s, alpha):
        m.pointwise_become_partial(s, 0, alpha)


class Create(ShowPartial):
    pass


ShowCreation = Create


class Uncreate(ShowPartial):
    introducer = False
    remover = True

    def __init__(self, mobject, rate_func=lambda t: smooth(1 - t), **kwargs):
        super().__init__(mobject, rate_func=rate_func, **kwargs)


class Write(ShowPartial):
    def __init__(self, mobject, run_time=None, lag_ratio=None, **kwargs):
        n = len(mobject.family_members_with_points())
        if run_time is None:
            text_len = sum(len(m.text) for m in mobject.get_family() if m.text)
            run_time = 1 if text_len < 15 else 2
        if lag_ratio is None:
            lag_ratio = min(4.0 / max(n, 1), 0.2) if n > 1 else 0
        super().__init__(mobject, run_time=run_time, lag_ratio=lag_ratio, **kwargs)

    def interpolate_submobject(self, m, s, alpha):
        if s.text is not None or s.fill_rgba[3] <= 0 or len(s.points) == 0:
            return super().interpolate_submobject(m, s, alpha)
        # A filled shape, a glyph of an equation above all: its outline is drawn, then it fills (DrawBorderThenFill)
        outlined = s.stroke_width > 0 and s.stroke_rgba[3] > 0
        pen = s.stroke_rgba[:3] if outlined else s.fill_rgba[:3]
        width = s.stroke_width if outlined else 1.5
        if alpha < 0.5:
            m.pointwise_become_partial(s, 0, alpha * 2)
            m.fill_rgba[3] = 0
            m.stroke_rgba = np.append(pen, 1.0)
            m.stroke_width = width
        else:
            fill = alpha * 2 - 1
            m.points = s.points.copy()
            m.fill_rgba[3] = s.fill_rgba[3] * fill
            m.stroke_rgba = np.append(pen, interpolate(1.0, s.stroke_rgba[3] if outlined else 0.0, fill))
            m.stroke_width = width if outlined or fill < 1 else s.stroke_width


class Unwrite(Write):
    introducer = False
    remover = True

    def __init__(self, mobject, rate_func=lambda t: smooth(1 - t), **kwargs):
        super().__init__(mobject, rate_func=rate_func, **kwargs)


DrawBorderThenFill = Write
AddTextLetterByLetter = Write


class Transform(Animation):
    def __init__(self, mobject, target_mobject=None, path_arc=0, replace_mobject_with_target_in_scene=False,
                 **kwargs):
        super().__init__(mobject, **kwargs)
        self.target_mobject = target_mobject
        self.path_arc = path_arc
        self.replace = replace_mobject_with_target_in_scene

    def create_target(self):
        return self.target_mobject

    def begin(self):
        self.target_copy = self.create_target().copy()
        _outline_for_morph(self.mobject, self.target_copy)
        align_data(self.mobject, self.target_copy)
        self.starting_mobject = self.mobject.copy()

    def interpolate_mobject(self, alpha):
        fams = list(zip(self.mobject.get_family(), self.starting_mobject.get_family(),
                        self.target_copy.get_family()))
        n = len(fams)
        for i, (m, s, t) in enumerate(fams):
            a = self._sub_alpha(alpha, i, n)
            m.interpolate_self(s, t, a)
            if self.path_arc and len(m.points) == len(s.points) == len(t.points):
                m.points = _arc_path(s.points, t.points, a, self.path_arc)

    def clean_up(self, scene):
        if self.replace:
            scene.replace(self.mobject, self.target_mobject)
        if self.remover:  # FadeOut and the like: gone from the scene once done, as Animation.clean_up has it
            scene.remove(self.mobject)

    def label(self):
        # The Transform family (ReplacementTransform, TransformFromCopy…) as one; what's built on it (Indicate) by its own name
        name = type(self).__name__
        return "Transform" if "Transform" in name else name


def _arc_path(p1, p2, alpha, arc):
    vects = p2 - p1
    centers = p1 + 0.5 * vects
    if arc != PI:
        centers += np.cross(OUT, vects / 2.0) / math.tan(arc / 2)
    R = rotation_matrix(alpha * arc)
    return centers + (p1 - centers) @ R.T


class ReplacementTransform(Transform):
    def __init__(self, mobject, target_mobject, **kwargs):
        super().__init__(mobject, target_mobject, replace_mobject_with_target_in_scene=True, **kwargs)


class TransformFromCopy(Transform):
    def __init__(self, mobject, target_mobject, **kwargs):
        super().__init__(mobject.copy(), target_mobject, replace_mobject_with_target_in_scene=True, **kwargs)


class FadeTransform(ReplacementTransform):
    pass


TransformMatchingShapes = ReplacementTransform
TransformMatchingTex = ReplacementTransform


class ClockwiseTransform(Transform):
    def __init__(self, mobject, target, **kwargs):
        super().__init__(mobject, target, path_arc=-PI, **kwargs)


class CounterclockwiseTransform(Transform):
    def __init__(self, mobject, target, **kwargs):
        super().__init__(mobject, target, path_arc=PI, **kwargs)


class MoveToTarget(Transform):
    def __init__(self, mobject, **kwargs):
        super().__init__(mobject, mobject.target, **kwargs)


class ApplyMethod(Transform):
    def __init__(self, method, *args, **kwargs):
        self.method, self.args = method, args
        super().__init__(method.__self__, **kwargs)

    def create_target(self):
        t = self.mobject.copy()
        getattr(t, self.method.__name__)(*self.args)
        return t


class _FadeBase(Transform):
    def __new__(cls, *mobjects, **kwargs):
        # FadeOut(a, b, …) fades them all together, as manim's does (FadeOut(*self.mobjects) to clear the screen).
        # Each gets a fade of its own, in an AnimationGroup the code doesn't write (so no group in the timeline, and a
        # clip in each one's row), and each is taken off the scene when done; run_time is the whole fade's.
        if len(mobjects) > 1:
            run_time = kwargs.pop("run_time", None)
            group = AnimationGroup(*(cls(m, **kwargs) for m in mobjects), run_time=run_time)
            group._unwritten = True
            return group
        return super().__new__(cls)

    def __init__(self, mobject, shift=None, scale=1.0, target_position=None, **kwargs):
        self.shift_vec = _vec(shift) if shift is not None else np.zeros(3)
        self.scale_factor = scale
        self.target_position = target_position
        super().__init__(mobject, **kwargs)

    def faded(self):
        m = self.mobject.copy().fade(1)
        if self.target_position is not None:
            tp = self.target_position
            m.move_to(tp.get_center() if isinstance(tp, Mobject) else tp)
        m.shift(self.shift_vec)
        if self.scale_factor != 1:
            m.scale(self.scale_factor)
        return m


class FadeIn(_FadeBase):
    introducer = True

    def begin(self):
        self.target_copy = self.mobject.copy()
        start = self.faded()
        start.shift(-2 * self.shift_vec)
        self.mobject.become(start)
        self.starting_mobject = start

    def label(self):
        return "FadeIn"


class FadeOut(_FadeBase):
    remover = True

    def create_target(self):
        return self.faded()

    def clean_up(self, scene):
        # Off the scene, and back as it was (as manim's FadeOut does): a later self.add(c) or FadeIn(c) shows it, not
        # an invisible copy shifted wherever the fade took it
        super().clean_up(scene)
        self.interpolate_mobject(0)

    def label(self):
        return "FadeOut"


class GrowFromCenter(Transform):
    introducer = True

    def begin(self):
        self.target_copy = self.mobject.copy()
        start = self.mobject.copy().scale(0.001)
        self.mobject.become(start)
        self.starting_mobject = start


class GrowFromPoint(GrowFromCenter):
    def __init__(self, mobject, point, **kwargs):
        self.point = _vec(point)
        super().__init__(mobject, **kwargs)

    def begin(self):
        self.target_copy = self.mobject.copy()
        start = self.mobject.copy().scale(0.001).move_to(self.point)
        self.mobject.become(start)
        self.starting_mobject = start


class GrowFromEdge(GrowFromCenter):
    def __init__(self, mobject, edge, **kwargs):
        self.edge = edge
        super().__init__(mobject, **kwargs)

    def begin(self):
        self.target_copy = self.mobject.copy()
        start = self.mobject.copy().scale(0.001, about_edge=self.edge)
        self.mobject.become(start)
        self.starting_mobject = start


class GrowArrow(GrowFromPoint):
    def __init__(self, arrow, **kwargs):
        super().__init__(arrow, arrow.get_start(), **kwargs)


class SpinInFromNothing(GrowFromCenter):
    def __init__(self, mobject, **kwargs):
        super().__init__(mobject, path_arc=PI, **kwargs)


class Rotate(Animation):
    def __init__(self, mobject, angle=PI, axis=OUT, about_point=None, rate_func=smooth, **kwargs):
        super().__init__(mobject, rate_func=rate_func, **kwargs)
        self.angle, self.axis, self.about_point = angle, axis, about_point

    def interpolate_mobject(self, alpha):
        self.mobject.become(self.starting_mobject)
        self.mobject.rotate(alpha * self.angle, self.axis, about_point=self.about_point
                            if self.about_point is not None else self.starting_mobject.get_center())


Rotating = Rotate


class Indicate(Transform):
    def __init__(self, mobject, scale_factor=1.2, color=YELLOW, rate_func=there_and_back, **kwargs):
        self.scale_factor, self.color = scale_factor, color
        super().__init__(mobject, rate_func=rate_func, **kwargs)

    def create_target(self):
        return self.mobject.copy().scale(self.scale_factor).set_color(self.color)


class Wiggle(Animation):
    def __init__(self, mobject, scale_value=1.1, rotation_angle=0.01 * TAU, n_wiggles=6, run_time=2, **kwargs):
        super().__init__(mobject, run_time=run_time, rate_func=linear, **kwargs)
        self.sv, self.ra, self.nw = scale_value, rotation_angle, n_wiggles

    def interpolate_mobject(self, alpha):
        self.mobject.become(self.starting_mobject)
        c = self.starting_mobject.get_center()
        self.mobject.scale(1 + (self.sv - 1) * there_and_back(alpha), about_point=c)
        self.mobject.rotate(math.sin(self.nw * TAU * alpha) * self.ra * there_and_back(alpha), about_point=c)


class Circumscribe(Animation):
    introducer = True
    remover = True

    def __init__(self, mobject, color=YELLOW, buff=SMALL_BUFF, run_time=1, **kwargs):
        rect = SurroundingRectangle(mobject, color=color, buff=buff)
        rect._src = mobject._src
        rect._lane_from = (mobject, "box around")
        super().__init__(rect, run_time=run_time, rate_func=linear, **kwargs)
        self.lane_target = mobject  # on the timeline, a clip on what it circles, not on its box

    def interpolate_mobject(self, alpha):
        a, b = max(0, 2 * alpha - 1), min(1, 2 * alpha)
        self.mobject.pointwise_become_partial(self.starting_mobject, smooth(a), smooth(b))


class Flash(Animation):
    """Short lines that shoot out from a point (or from a mobject's centre) and vanish."""
    introducer = True
    remover = True

    def __init__(self, point, line_length=0.2, num_lines=12, flash_radius=0.1, line_stroke_width=3, color=YELLOW,
                 time_width=1, run_time=1.0, **kwargs):
        center = point.get_center() if isinstance(point, Mobject) else _vec(point)
        lines = VGroup()
        for angle in np.arange(0, TAU, TAU / num_lines):
            u = np.array([math.cos(angle), math.sin(angle), 0])
            lines.add(Line(center + u * flash_radius, center + u * (flash_radius + line_length), color=color,
                           stroke_width=line_stroke_width))
        lines._src = point._src if isinstance(point, Mobject) else _user_line()
        for line in lines:
            line._src = lines._src
        self.time_width = time_width
        super().__init__(lines, run_time=run_time, **kwargs)
        if isinstance(point, Mobject):
            self.lane_target = point  # flashing a thing: the clip is on its lane

    def interpolate_submobject(self, m, s, alpha):
        if len(s.points) == 0:
            return
        upper = alpha * (1 + self.time_width)
        lower = upper - self.time_width
        m.pointwise_become_partial(s, min(max(lower, 0), 1), min(max(upper, 0), 1))
        m.stroke_rgba[3] = s.stroke_rgba[3] * (1 if 0 < alpha < 1 else 0)


class ScaleInPlace(Transform):
    def __init__(self, mobject, scale_factor, **kwargs):
        self.scale_factor = scale_factor
        super().__init__(mobject, **kwargs)

    def create_target(self):
        return self.mobject.copy().scale(self.scale_factor)


class FadeToColor(Transform):
    def __init__(self, mobject, color, **kwargs):
        self.color = color
        super().__init__(mobject, **kwargs)

    def create_target(self):
        return self.mobject.copy().set_color(self.color)


class ApplyMatrix(Transform):
    def __init__(self, matrix, mobject, about_point=ORIGIN, **kwargs):
        self.matrix, self.about_point = matrix, about_point
        super().__init__(mobject, **kwargs)

    def create_target(self):
        return self.mobject.copy().apply_matrix(self.matrix, about_point=self.about_point)


class ApplyFunction(Transform):
    """function(a copy of it) is what it becomes."""

    def __init__(self, function, mobject, **kwargs):
        self.function = function
        super().__init__(mobject, **kwargs)

    def create_target(self):
        return self.function(self.mobject.copy())


class ApplyPointwiseFunction(Transform):
    """Each of its points p moved to function(p)."""

    def __init__(self, function, mobject, **kwargs):
        self.function = function
        super().__init__(mobject, **kwargs)

    def create_target(self):
        return self.mobject.copy().apply_function(self.function)


class ShrinkToCenter(Transform):
    remover = True

    def create_target(self):
        return self.mobject.copy().scale(0)

    def clean_up(self, scene):
        self.interpolate_mobject(0)
        super().clean_up(scene)


class CyclicReplace(Transform):
    """Each moves to where the next one is, the last to where the first was, along an arc."""

    def __init__(self, *mobjects, path_arc=PI / 2, **kwargs):
        self.group = VGroup(*mobjects)
        super().__init__(self.group, path_arc=path_arc, **kwargs)

    def create_target(self):
        target = self.group.copy()
        subs = target.submobjects
        centers = [m.get_center() for m in self.group.submobjects]
        for i, m in enumerate(subs):
            m.move_to(centers[(i + 1) % len(centers)])
        return target


class Swap(CyclicReplace):
    pass


class ShowPassingFlash(Animation):
    """A short stretch of the outline that runs along it once, start to end: the shape itself isn't left behind."""
    introducer = True
    remover = True

    def __init__(self, mobject, time_width=0.1, **kwargs):
        self.time_width = time_width
        super().__init__(mobject, **kwargs)

    def interpolate_submobject(self, m, s, alpha):
        if len(s.points) == 0:
            return
        upper = alpha * (1 + self.time_width)
        lower = upper - self.time_width
        m.pointwise_become_partial(s, min(max(lower, 0), 1), min(max(upper, 0), 1))
        m.fill_rgba[3] = 0


class FocusOn(Animation):
    """A spotlight that closes in on a point (or a mobject's centre), from wider than the frame."""
    introducer = True
    remover = True

    def __init__(self, focus_point, opacity=0.2, color=GREY, run_time=2, **kwargs):
        center = focus_point.get_center() if isinstance(focus_point, Mobject) else _vec(focus_point)
        dot = Dot(center, radius=FRAME_X_RADIUS + FRAME_Y_RADIUS, color=color, fill_opacity=0)
        dot._src = focus_point._src if isinstance(focus_point, Mobject) else _user_line()
        self.opacity = opacity
        super().__init__(dot, run_time=run_time, **kwargs)
        if isinstance(focus_point, Mobject):
            self.lane_target = focus_point

    def interpolate_mobject(self, alpha):
        self.mobject.become(self.starting_mobject)
        self.mobject.scale(interpolate(1, 0.0001, alpha))
        self.mobject.fill_rgba[3] = self.opacity * alpha


class ApplyWave(Animation):
    """A ripple that runs across the mobject from left to right, pushing it aside (up, by default) as it passes."""

    def __init__(self, mobject, direction=UP, amplitude=0.2, time_width=1, ripples=1, run_time=2, **kwargs):
        self.direction, self.amplitude = _vec(direction), amplitude
        self.time_width, self.ripples = time_width, ripples
        super().__init__(mobject, run_time=run_time, rate_func=linear, **kwargs)

    def begin(self):
        super().begin()
        self.left, self.width = self.starting_mobject.get_left()[0], max(self.starting_mobject.get_width(), 1e-6)

    def interpolate_submobject(self, m, s, alpha):
        if len(s.points) == 0:
            return
        u = (s.points[:, 0] - self.left) / self.width  # 0 at the left edge, 1 at the right
        phase = (u - (alpha * (1 + self.time_width) - self.time_width)) / self.time_width
        inside = (phase >= 0) & (phase <= 1)
        p = np.clip(phase, 0, 1)
        lift = np.where(inside, np.sin(p * PI * self.ripples) * np.sin(p * PI), 0)  # ripples, eased in and out
        m.points = s.points + np.outer(lift * self.amplitude, self.direction)


class Broadcast(Animation):
    """Rings that spread out from a point one after another and fade as they go."""
    introducer = True

    def __init__(self, focal_point, n_mobs=5, initial_opacity=1, final_opacity=0, initial_width=0, remover=True,
                 color=WHITE, big_radius=1, run_time=3, lag_ratio=0.2, **kwargs):
        center = focal_point.get_center() if isinstance(focal_point, Mobject) else _vec(focal_point)
        rings = VGroup(*[Circle(radius=big_radius, color=color).move_to(center) for _ in range(n_mobs)])
        rings._src = focal_point._src if isinstance(focal_point, Mobject) else _user_line()
        for ring in rings:
            ring._src = rings._src
        self.center, self.small = center, max(initial_width / 2, 1e-4) / big_radius
        self.opacities = (initial_opacity, final_opacity)
        super().__init__(rings, run_time=run_time, rate_func=linear, lag_ratio=lag_ratio, **kwargs)
        self.remover = remover
        if isinstance(focal_point, Mobject):
            self.lane_target = focal_point

    def clip_kind(self):
        return "animate"

    def interpolate_submobject(self, m, s, alpha):
        if len(s.points) == 0:
            return
        m.points = self.center + (s.points - self.center) * interpolate(self.small, 1, smooth(alpha))
        m.stroke_rgba[3] = interpolate(*self.opacities, alpha) if 0 < alpha < 1 else 0


class Restore(Transform):
    def __init__(self, mobject, **kwargs):
        super().__init__(mobject, mobject.saved_state, **kwargs)


class MoveAlongPath(Animation):
    def __init__(self, mobject, path, rate_func=linear, **kwargs):
        super().__init__(mobject, rate_func=rate_func, **kwargs)
        self.path = path

    def interpolate_mobject(self, alpha):
        self.mobject.move_to(self.path.point_from_proportion(alpha))


class UpdateFromFunc(Animation):
    def __init__(self, mobject, update_function, **kwargs):
        super().__init__(mobject, **kwargs)
        self.fn = update_function

    def interpolate_mobject(self, alpha):
        self.fn(self.mobject)


class UpdateFromAlphaFunc(UpdateFromFunc):
    def interpolate_mobject(self, alpha):
        self.fn(self.mobject, alpha)


class AnimationGroup(Animation):
    def __init__(self, *animations, lag_ratio=0, run_time=None, rate_func=linear, **kwargs):
        self.animations = [_to_animation(a) for a in animations]
        self.group_lag = lag_ratio
        self._compute_timings()
        super().__init__(None, run_time=run_time if run_time is not None else self.max_end,
                         rate_func=rate_func)

    def _compute_timings(self):
        t = 0.0
        self.timings = []
        for a in self.animations:
            self.timings.append((t, t + a.run_time))
            t += a.run_time * self.group_lag
        self.max_end = max((e for _, e in self.timings), default=0.0)

    def begin(self):
        # Succession-style groups start each animation lazily so it sees the state
        # left by the previous one; others start everything up front like Manim.
        self.started = [False] * len(self.animations)
        if self.group_lag < 1:
            for i in range(len(self.animations)):
                self._ensure_started(i)

    def _ensure_started(self, i):
        if not self.started[i]:
            self.started[i] = True
            self.scene._begin(self.animations[i])

    def interpolate(self, alpha):
        t = self.rate_func(alpha) * self.max_end
        for i, (a, (s, e)) in enumerate(zip(self.animations, self.timings)):
            if t >= s or i == 0:
                self._ensure_started(i)
                sub = (t - s) / (e - s) if e > s else 1.0
                a.interpolate(min(max(sub, 0), 1))

    def finish(self, scene):
        for i, a in enumerate(self.animations):
            self._ensure_started(i)
            a.finish(scene)

    def clean_up(self, scene):
        for a in self.animations:
            a.clean_up(scene)

    def get_all_mobjects(self):
        out = []
        for a in self.animations:
            out.extend(a.get_all_mobjects())
        return out

    def label(self):
        return type(self).__name__


class LaggedStart(AnimationGroup):
    def __init__(self, *animations, lag_ratio=0.05, **kwargs):
        super().__init__(*animations, lag_ratio=lag_ratio, **kwargs)


class Succession(AnimationGroup):
    def __init__(self, *animations, lag_ratio=1, **kwargs):
        super().__init__(*animations, lag_ratio=lag_ratio, **kwargs)


def LaggedStartMap(anim_class, group, lag_ratio=0.05, **kwargs):
    g = LaggedStart(*(anim_class(m) for m in group), lag_ratio=lag_ratio, **kwargs)
    g._made_by = "LaggedStartMap"  # the timeline names its group as the code does
    return g


class _AnimationBuilder:
    def __init__(self, mobject):
        self.mobject = mobject
        self.target = mobject.copy()
        self.kwargs = {}
        self.methods = []

    def __call__(self, **kwargs):
        self.kwargs.update(kwargs)
        return self

    def __getattr__(self, name):
        method = getattr(self.target, name)

        def update_target(*args, **kwargs):
            method(*args, **kwargs)
            self.methods.append(name)
            return self
        return update_target

    def build(self):
        anim = Transform(self.mobject, self.target, **self.kwargs)
        anim._label = ".animate." + ".".join(self.methods)
        anim.label = lambda: anim._label
        return anim


def _to_animation(a):
    if isinstance(a, _AnimationBuilder):
        return a.build()
    if isinstance(a, Animation):
        return a
    raise TypeError(f"Expected an Animation, got {type(a).__name__}. "
                    f"Did you forget .animate, or to wrap it in an animation like Create(...)?")


# ---------------------------------------------------------------------------
# Scene
# ---------------------------------------------------------------------------

class _CameraFrame(Mobject):
    """What the camera sees, as a rectangle you can scale, move and animate (self.camera.frame). It starts as the
    whole frame. It's never drawn: Scene._capture reads where it is and how wide, and places everything to match."""

    def __init__(self):
        super().__init__()
        w, h = FRAME_X_RADIUS, FRAME_Y_RADIUS
        self.points = np.array([[-w, h, 0], [w, h, 0], [w, -h, 0], [-w, -h, 0]], dtype=float)
        self.name = "camera"


class _Camera:
    def __init__(self):
        self.background_color = config.background_color
        self.frame = _CameraFrame()

    @property
    def frame_width(self):
        return self.frame.get_width()

    @property
    def frame_height(self):
        return self.frame.get_height()

    @property
    def frame_center(self):
        return self.frame.get_center()

    def auto_zoom(self, mobjects, margin=0, only_mobjects_in_frame=False, animate=True):
        """Moves and resizes the frame to fit the mobjects, as an animation unless animate=False."""
        group = VGroup(*(mobjects if isinstance(mobjects, (list, tuple)) else [mobjects]))
        lo, hi = group._bbox()
        w, h = hi[0] - lo[0] + margin, hi[1] - lo[1] + margin
        width = max(w, h * FRAME_WIDTH / FRAME_HEIGHT, 1e-6)
        target = self.frame.animate if animate else self.frame
        return target.move_to((lo + hi) / 2).set(width=width)


class _Interrupted(Exception):
    pass


class _SeekDone(BaseException):
    """A seek bake has drawn its one frame: nothing after it is needed (BaseException, so user code's except Exception
    doesn't catch it)."""


class Scene:
    def __init__(self, emit=None):
        self.mobjects = []
        self.camera = _Camera()
        self.fps = config.frame_rate
        self.time = 0.0
        self._emit = emit
        self._frames = []
        self._frame_count = 0
        self._strings = {}
        self._new_strings = []
        self._sections = []
        self._adds = []
        self._named = {}  # variable name -> line, for every mobject construct() has named (a lane, animated or not)
        self._new_named = []
        self._construct = None  # construct()'s frame, kept to read its variables once it has returned
        self._trackers = {}  # lane name -> ValueTracker whose value the timeline plots
        self._unnamed = {}  # id -> (mobject, lane, line) for things no variable holds: a lane each
        self._values = {}
        self._seek = None  # a frame number: bake only that frame (as fast as can be) and stop

    def construct(self):
        pass

    def setup(self):
        pass

    # --- mobject management ------------------------------------------------
    def _all_family_ids(self):
        ids = set()
        for m in self.mobjects:
            ids.update(id(x) for x in m.get_family())
        return ids

    def add(self, *mobs):
        frame = sys._getframe(1)
        self._note_names()
        if frame.f_code.co_filename == USER_FILENAME:
            # Name the lane from construct()'s own variables, not a helper's locals (see play())
            name_frame = _construct_frame() or frame
            for m in mobs:
                self._adds.append({**self._lane_info(m, name_frame), "kind": "appear", "frame": self._frame_count, "line": frame.f_lineno})
        for m in mobs:
            if m in self.mobjects:
                self.mobjects.remove(m)
            self.mobjects.append(m)
        return self

    def _note_names(self, frame=None):
        """Every mobject construct() holds in a variable gets a timeline lane, even one nothing animates (a
        Transform's target, say). Parts of another named mobject (a loop's `d` over `dots`) share its lane."""
        frame = frame or _construct_frame()
        if frame is None:
            return
        self._construct = frame
        mobs = {k: v for k, v in frame.f_locals.items() if isinstance(v, Mobject) and not k.startswith("_")}
        parts = {id(x) for v in mobs.values() for x in v.get_family()[1:]}
        for k, v in mobs.items():
            if id(v) in parts or self._named.get(k) == v._src:
                continue
            self._named[k] = v._src
            self._new_named.append({"lane": k, "lane_line": v._src})

    def _lane_info(self, mob, frame):
        name, owner = _lane(mob, frame)
        local = frame.f_locals if frame is not None else {}
        if owner is mob and not any(v is mob for v in local.values()):
            # Nothing names it (a copy TransformFromCopy makes, Circumscribe's box): a lane of its own, named for
            # what it came from where that's known, at the line it first shows up on
            known = self._unnamed.get(id(mob))
            if known is None:
                came = getattr(mob, "_lane_from", None)
                base = f"{came[1]} {_lane(came[0], frame)[0]}" if came else mob.name
                taken = {k for _, k, _ in self._unnamed.values()}
                label, n = base, 2
                while label in taken or label in local:
                    label, n = f"{base} ({n})", n + 1
                known = self._unnamed[id(mob)] = (mob, label, frame.f_lineno if frame is not None else mob._src)
            return {"lane": known[1], "lane_line": known[2], "redraw": bool(mob.updaters), "unnamed": True}
        if isinstance(owner, ValueTracker):
            self._trackers.setdefault(name, owner)
        return {"lane": name, "lane_line": owner._src, "redraw": bool(owner.updaters)}

    def remove(self, *mobs):
        for m in mobs:
            if m in self.mobjects:
                self.mobjects.remove(m)
            else:
                for top in self.mobjects:
                    for f in top.get_family():
                        if m in f.submobjects:
                            f.submobjects.remove(m)
        return self

    def replace(self, old, new):
        if old in self.mobjects:
            self.mobjects[self.mobjects.index(old)] = new
        else:
            self.add(new)
        return self

    def clear(self):
        self.mobjects = []
        return self

    def bring_to_front(self, *mobs):
        return self.add(*mobs)

    def bring_to_back(self, *mobs):
        for m in mobs:
            if m in self.mobjects:
                self.mobjects.remove(m)
        self.mobjects = list(mobs) + self.mobjects
        return self

    # --- time ---------------------------------------------------------------
    def play(self, *args, run_time=None, rate_func=None, lag_ratio=None, **kwargs):
        for key in kwargs:  # self.play(..., run_tim=2): a slip, said, not a play at its old length
            near = difflib.get_close_matches(key, ["run_time", "rate_func", "lag_ratio"], n=1, cutoff=0.8)
            if near:
                raise TypeError(f"play() got an unexpected keyword argument '{key}'. Did you mean '{near[0]}'?")
        anims = [_to_animation(a) for a in args]
        if not anims:
            total = 1.0 if run_time is None else run_time
            if isinstance(total, (int, float)) and total <= 0:
                raise ValueError(f"self.play(run_time={total:g}) is {'no time at all' if total == 0 else 'less than no time'}: a play needs a run_time more than 0")
            self._note_names()
            frame = _user_frame()
            line = frame.f_lineno if frame is not None else 0
            start = self._frame_count
            on_start = self._on_screen()
            self._run([], total)
            self._section(start, line, "play()", (), on_start, (), kind="play")
            return
        for a in anims:
            if run_time is not None:
                a.run_time = run_time
                if isinstance(a, AnimationGroup):
                    a._compute_timings()
            if rate_func is not None:
                a.rate_func = rate_func
        total = max(a.run_time for a in anims)
        self._note_names()
        frame = _user_frame()
        line = frame.f_lineno if frame is not None else 0
        # A lane is named from construct()'s own variables, not a helper's locals: an animation a helper runs on the
        # caller's object — say(old, …) fading the old caption — belongs on that object's lane (its construct name,
        # e.g. top), and a helper's private object gets an unnamed lane. Either way the lane never carries a bare
        # local name (old, new) that the editor would write into construct-scope code, where it isn't defined.
        name_frame = _construct_frame() or frame
        start = self._frame_count
        clips, seen, groups = [], set(), []
        for top in anims:
            # A group's animations each a clip of its own, when it runs in the group (a LaggedStart's one after another)
            for a, t0, t1, g in _leaves(top, 0.0, top.run_time, groups):
                first = start + int(round(t0 * self.fps))
                last = max(first + 1, start + int(round(t1 * self.fps)))
                for m in _targets(a):
                    info = self._lane_info(m, name_frame)
                    if (info["lane"], id(a)) in seen:
                        continue
                    seen.add((info["lane"], id(a)))
                    clips.append({**info, "label": a.label(), "kind": a.clip_kind(), "start": first, "end": last, "group": g})
        # Each group in the play, in frames, with the rows of what's in it (the timeline draws a bracket round them)
        for i, g in enumerate(groups):
            g["start"] = start + int(round(g.pop("t0") * self.fps))
            g["end"] = max(g["start"] + 1, start + int(round(g.pop("t1") * self.fps)))
            g["lanes"] = []
        for c in clips:
            for i in range(len(groups)):  # in a group, and in every group round it
                j = c["group"]
                while j is not None and j != i:
                    j = groups[j]["parent"]
                if j == i and c["lane"] not in groups[i]["lanes"]:
                    groups[i]["lanes"].append(c["lane"])
        on_start = self._on_screen()
        self._run(anims, total)
        self._section(start, line, ", ".join(a.label() for a in anims), clips, on_start, groups, kind="play")

    def wait(self, duration=1.0, stop_condition=None, frozen_frame=None):
        if isinstance(duration, (int, float)) and duration <= 0:  # manim too: no wait of no time, or less
            raise ValueError(f"self.wait({duration:g}) is {'no time at all' if duration == 0 else 'less than no time'}: a wait is some seconds more than 0, like self.wait(0.5)")
        self._note_names()
        line = _user_line()
        start = self._frame_count
        on_start = self._on_screen()
        self._run([], duration)
        self._section(start, line, f"wait({duration:g})", (), on_start, kind="wait")

    pause = wait

    def wait_until(self, stop_condition, max_time=60):
        line = _user_line()
        start = self._frame_count
        dt = 1 / self.fps
        t = 0
        while t < max_time and not stop_condition():
            self._update(dt, set())
            self._capture()
            t += dt
        self._section(start, line, "wait_until", kind="wait")

    def _run(self, anims, total):
        anim_ids = set()
        for a in anims:
            self._begin(a)
            for m in a.get_all_mobjects():
                if getattr(a, "suspend_updating", True):
                    anim_ids.update(id(x) for x in m.get_family())
        n = max(1, int(round(total * self.fps)))
        dt = total / n
        steps = range(1, n + 1)
        if self._seek is not None and not self._any_updaters():
            # Seeking, with nothing that needs every step: jump straight to the frame wanted, or past this play
            first = self._frame_count
            if not first <= self._seek < first + n:
                self._frame_count += n
                self.time += total
                steps = ()
            else:
                skip = self._seek - first
                self._frame_count += skip
                self.time += skip * dt
                steps = (skip + 1,)
        for i in steps:
            t = i * dt
            for a in anims:
                a.interpolate(t / a.run_time if a.run_time > 0 else 1.0)
            self._update(dt, anim_ids)
            self._capture()
        for a in anims:
            a.finish(self)
            a.clean_up(self)
        self._flush()

    def _begin(self, anim):
        if isinstance(anim, AnimationGroup):
            anim.scene = self
            anim.begin()
            anim._ensure_started(0) if anim.animations else None
            return
        anim.begin()
        mob = anim.mobject
        if mob is None or isinstance(anim, Wait):
            return
        if id(mob) not in self._all_family_ids() and mob is not self.camera.frame:
            self.add(mob)
        if anim.introducer:
            anim.interpolate(0)

    def _any_updaters(self):
        if self.camera.frame.updaters:
            return True
        return any(m.updaters for top in self.mobjects for m in top.get_family())

    def _update(self, dt, skip_ids):
        self.time += dt
        frame = self.camera.frame
        if frame.updaters and id(frame) not in skip_ids and frame not in self.mobjects:
            for fn, wants_dt in list(frame.updaters):
                frame._run_updater(fn, wants_dt, dt)
        for top in list(self.mobjects):
            for m in top.get_family():
                if m.updaters and id(m) not in skip_ids:
                    for fn, wants_dt in list(m.updaters):
                        m._run_updater(fn, wants_dt, dt)

    # --- frame capture ---------------------------------------------------------
    def _str_index(self, s):
        idx = self._strings.get(s)
        if idx is None:
            idx = len(self._strings)
            self._strings[s] = idx
            self._new_strings.append(s)
        return idx

    def _capture(self):
        if self._seek is not None and self._frame_count != self._seek:
            self._frame_count += 1  # not the frame wanted: only counted
            return
        parts = []
        seen = set()
        # Where the camera is: everything is placed as the frame sees it, so the page draws frames the same as ever
        frame = self.camera.frame
        center = frame.get_center()[:2]
        zoom = FRAME_WIDTH / max(frame.get_width(), 1e-6)
        moved = abs(zoom - 1) > 1e-9 or np.abs(center).max() > 1e-9
        order = []
        for top in self.mobjects:
            for m in top._draw_order():
                if id(m) in seen or not m.drawable or len(m.points) == 0:
                    continue
                seen.add(id(m))
                order.append(m)
        order.sort(key=lambda m: m.z_index)  # stable: the same z keeps the order they're in
        for m in order:
            if m.text is not None:
                if m.fill_rgba[3] <= 0 or m.reveal <= 0:
                    continue
                kind, sidx = 1, self._str_index(m.text)
            else:
                if (m.stroke_rgba[3] <= 0 or m.stroke_width <= 0) and m.fill_rgba[3] <= 0:
                    continue
                kind, sidx = 0, 0
            pts = (m.points[:, :2] - center) * zoom if moved else m.points[:, :2]
            hdr = np.array([kind, m._src, len(pts), *m.stroke_rgba, m.stroke_width * (zoom if moved else 1), *m.fill_rgba,
                            sidx, m.reveal, m.font], dtype=np.float32)
            assert len(hdr) == HEADER, f"header is {len(hdr)} floats, not {HEADER} — update frames.js HEADER/F too"
            parts.append(hdr)
            parts.append(pts.astype(np.float32).ravel())
        self._frames.append(np.concatenate(parts) if parts else np.zeros(0, dtype=np.float32))
        for name, tracker in self._trackers.items():
            self._values.setdefault(name, {"start": self._frame_count, "values": []})["values"].append(tracker.get_value())
        self._frame_count += 1
        if self._seek is not None:
            self._seek = None
            self._flush()
            raise _SeekDone()

    def _section(self, start, line, label, clips=(), on_start=None, groups=(), kind="play"):
        # Which of construct()'s variables are on screen as it starts and as it ends: the timeline offers an animation
        # that brings one in, or one for something already there, to suit
        self._sections.append({"start": start, "end": self._frame_count, "line": line, "label": label, "kind": kind,
                               "clips": list(clips), "groups": list(groups),
                               "on_start": on_start if on_start is not None else self._on_screen(), "on_end": self._on_screen()})
        self._flush()

    def _on_screen(self):
        frame = self._construct or _construct_frame()
        if frame is None:
            return []
        ids = self._all_family_ids()
        return sorted(k for k, v in frame.f_locals.items() if isinstance(v, Mobject) and not k.startswith("_") and id(v) in ids)

    def _flush(self):
        if self._seek is not None:
            return  # seeking: only the one frame is sent
        if not self._frames or self._emit is None:
            if self._emit is not None and (self._sections or self._new_named):
                self._emit(np.zeros(0, dtype=np.float32), np.zeros(0, dtype=np.int32), self._meta())
            return
        data = np.concatenate(self._frames).astype(np.float32)
        lengths = np.array([len(f) for f in self._frames], dtype=np.int32)
        self._frames = []
        self._emit(data, lengths, self._meta())

    def _meta(self):
        meta = {
            "strings": self._new_strings,
            "sections": self._sections,
            "adds": self._adds,
            "names": self._new_named,
            "values": self._values,
            "background": rgb_to_hex(color_to_rgb(self.camera.background_color)),
            "font": getattr(config, "text_font_css", "") or "",
            "fps": self.fps,
        }
        self._new_strings = []
        self._sections = []
        self._adds = []
        self._new_named = []
        self._values = {}
        return json.dumps(meta)

    def render(self):
        self.setup()
        self.construct()
        if self._construct is not None:
            self._note_names(self._construct)  # mobjects made after its last play()/wait(): their variables as it ended
        if self._frame_count == 0:
            self._capture()
        self._flush()


class MovingCameraScene(Scene):
    """manim's scene with a camera you can move: self.camera.frame. Here every Scene has one, so this is only the
    name manim needs."""


class ZoomedScene(MovingCameraScene):
    """Not manim's zoomed inset (a second, magnified picture of part of the scene): frames here are drawn once, with
    nothing to clip a second copy to. The name is kept so scenes that only move the camera still run."""


# ---------------------------------------------------------------------------
# Entry point used by the worker
# ---------------------------------------------------------------------------

def _run_user_scene(source, emit, fps=30, scene_name=None, seek=None, style=None):
    try:
        return _run_user_scene_inner(source, emit, fps, scene_name, seek, style)
    except NameError as e:
        _hint_name(e)
        raise
    except AttributeError as e:
        if getattr(e, "name", None) in _NOT_YET_METHODS:
            _not_yet(e, f".{e.name}()")
        raise
    except TypeError as e:
        text = _text_number(e, source)
        if text is None:
            raise
        raise TypeError(text).with_traceback(e.__traceback__) from None


def _text_number(e, source):
    """A number written in quotes (radius="2") ends up in numpy's arithmetic as a string, and the error is about
    ufuncs and dtype('<U1'). Said plainly instead, naming the quoted number on the line it came from."""
    import re
    import traceback
    msg = str(e)
    about_text = "dtype('<U" in msg or re.search(r"\bstr\b", msg)
    if not about_text:
        return None
    lines = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename == USER_FILENAME]
    row = source.splitlines()[lines[-1] - 1] if lines and 0 < lines[-1] <= len(source.splitlines()) else ""
    quoted = re.search(r"""(["'])(-?\d+(?:\.\d+)?)\1""", row)
    if not quoted and "dtype('<U" not in msg:
        return None  # some other str mix-up ("a" + 1): Python's own words name it well enough
    if not quoted:
        return "A number was given as text (in quotes): write numbers without quotes, like 2 rather than \"2\""
    return (f"{quoted.group(0)} is text, not a number: write it without the quotes. "
            f"Did you mean '{quoted.group(2)}'?")


# manim's own names that Manimator hasn't got yet: said so, not "Did you mean" something close in spelling (BOLD isn't
# GOLD, match_height isn't get_height), which its fix button would put in the code
_NOT_YET = set("""
RegularPolygram DashedVMobject AnnotationDot Matrix IntegerMatrix DecimalMatrix MobjectMatrix ComplexPlane PolarPlane
UnitInterval BarChart ImplicitFunction StreamLines Graph DiGraph SVGMobject ImageMobject VMobjectFromSVGPath
ComplexValueTracker FadeTransformPieces Homotopy ComplexHomotopy ApplyComplexFunction ChangeDecimalToValue ChangeSpeed
MaintainPositionRelativeTo Blink ShowIncreasingSubsets ShowSubmobjectsOneByOne AddTextWordByWord
RemoveTextLetterByLetter TypeWithCursor SpiralIn turn_animation_into_updater ThreeDScene SpecialThreeDScene ThreeDAxes
ThreeDCamera Surface Sphere Cube Prism Cone Cylinder Torus Dot3D Line3D Arrow3D Polyhedron Tetrahedron Octahedron
Icosahedron Dodecahedron LinearTransformationScene VectorScene ManimBanner SampleSpace
""".split())
_NOT_YET_METHODS = set("""
set_sheen apply_complex_function proportion_from_point get_anchors get_points_defining_boundary insert_n_curves
add_points_as_corners make_smooth get_subcurve get_arc_length set_shade_in_3d
""".split())


def _not_yet(e, name):
    e.args = (f"{name} is part of manim, but Manimator doesn't have it yet: the docs tab shows what it has",)
    e.name = None  # so Python's traceback doesn't add a "Did you mean" of its own


def _hint_name(e):
    """A name Python finds no near one for (BLEU, Sqaure: letters swapped, which it doesn't count as close), offered
    from manim's own names when one is near enough. Python's own hint, when it has one, is left as it is."""
    import difflib
    import traceback
    name = getattr(e, "name", None)
    if not name or not e.args:
        return
    if name in _NOT_YET:
        return _not_yet(e, name)
    try:
        if traceback._compute_suggestion_error(e, e.__traceback__, name):
            return
    except Exception:
        pass
    import builtins
    known = [k for k in globals() if not k.startswith("_")] + [k for k in dir(builtins) if not k.startswith("_")]
    near = difflib.get_close_matches(name, known, n=1, cutoff=0.7) or difflib.get_close_matches(name.upper(), known, n=1, cutoff=0.7)
    if near and near[0] != name:
        e.args = (f"{e.args[0]}. Did you mean: '{near[0]}'?",) + e.args[1:]


def _check_bare(source):
    """Each line that is only an expression (FadeOut(c), self.play) goes through _bare, which says so when what it made
    can't do anything there. Line numbers are kept, so the error points at the line."""
    import ast
    tree = ast.parse(source, USER_FILENAME)

    class Wrap(ast.NodeTransformer):
        def visit_Expr(self, node):
            if isinstance(node.value, ast.Constant):  # a docstring
                return node
            call = ast.Call(func=ast.Name(id="_manimator_bare", ctx=ast.Load()), args=[node.value], keywords=[])
            node.value = ast.copy_location(call, node.value)
            return node

    return ast.fix_missing_locations(Wrap().visit(tree))


def _bare(value):
    """A line that makes an animation and drops it, or names a method without calling it: said, not silently nothing"""
    if isinstance(value, (Animation, _AnimationBuilder)):
        raise TypeError("This animation is made but never played: put it inside self.play(...)")
    func = getattr(value, "__func__", None)
    owner = getattr(value, "__self__", None)
    if func is not None and isinstance(owner, (Scene, Mobject)):
        raise TypeError(f"{func.__name__} is named but not run: it needs brackets, like {func.__name__}()")
    return value


# A palette role -> the manim colour names it stands in for, so a style's colours reach code written with BLUE, RED, …
_STYLE_COLOR_MAP = {
    "text": ("WHITE",),
    "muted": ("GREY", "GRAY"),
    "accent1": ("BLUE", "TEAL"),
    "accent2": ("GREEN",),
    "accent3": ("YELLOW", "GOLD", "ORANGE"),
    "accent4": ("RED", "MAROON", "PINK", "PURPLE"),
}


def _apply_style(style):
    """Apply a style for one bake: set the background, default ink and body font on config, and remap manim's colour-name
    globals onto the palette (so `from manim import *` and color_to_rgb("blue") follow it). `style` is a dict of palette
    roles plus "font", a JSON string of the same, or None. Returns a function that undoes the global remap, to be called
    in a finally so the next bake starts clean."""
    if isinstance(style, str):
        try:
            style = json.loads(style)
        except Exception:
            style = None
    if not isinstance(style, dict):
        return lambda: None
    if style.get("background"):
        config.background_color = style["background"]
    if style.get("text"):
        config.default_text_color = style["text"]
        config.default_stroke_color = style["text"]
    config.text_font_css = style.get("font") or ""
    g = globals()
    saved = {}
    for role, names in _STYLE_COLOR_MAP.items():
        hexval = style.get(role)
        if not hexval:
            continue
        for name in names:
            if name in g:
                saved.setdefault(name, g[name])
                g[name] = hexval
    def restore():
        for name, val in saved.items():
            g[name] = val
    return restore


def _run_user_scene_inner(source, emit, fps, scene_name, seek, style=None):
    config.frame_rate = fps
    # Start every bake from manim's plain look, then let a style replace what it wants (so no style == no change).
    config.background_color = BLACK
    config.default_text_color = WHITE
    config.default_stroke_color = WHITE
    config.text_font_css = ""
    restore = _apply_style(style)
    try:
        ns = {"__name__": "__scene__"}
        ns["_manimator_bare"] = _bare
        exec(compile(_check_bare(source), USER_FILENAME, "exec"), ns)
        scenes = [v for v in ns.values() if isinstance(v, type) and issubclass(v, Scene) and v.__module__ == "__scene__"
                  and v is not Scene]
        if not scenes:
            # Said plainly (it's shown as text, so no backticks), and matched by the editor, which offers to add one
            raise RuntimeError("No scene to play: the code needs a class like class MyScene(Scene): with a construct(self) in it")
        cls = next((s for s in scenes if s.__name__ == scene_name), scenes[-1])
        scene = cls(emit=emit)
        if seek is None:
            scene.render()
        else:
            # Only frame `seek` (or the last, if the scene is shorter), sent as the one frame of the bake
            scene._seek = int(seek)
            try:
                scene.setup()
                scene.construct()
                scene._seek = scene._frame_count
                scene._capture()
            except _SeekDone:
                pass
        return cls.__name__, [s.__name__ for s in scenes]
    finally:
        restore()


__all__ = [k for k in dir() if not k.startswith("_")]
