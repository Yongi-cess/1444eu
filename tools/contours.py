"""Trace pixel edges, keeping diagonal islands separate and preserving interior holes."""
from collections import defaultdict
from math import ceil, hypot

import numpy as np


def capital_land(mask, province_ids, capital):
    """Keep contiguous land around a point inside the capital province."""
    seeds = np.argwhere(mask & (province_ids == capital))
    if not len(seeds):
        raise ValueError(f"Capital province {capital} missing from country mask")
    # The mean can lie outside an irregular province, so use a real land pixel.
    nearest = np.sum((seeds - seeds.mean(axis=0))**2, axis=1).argmin()
    y, x = seeds[nearest].tolist()
    selected = np.zeros_like(mask, dtype=bool)
    selected[y, x] = True
    todo = [(y, x)]
    h, w = mask.shape
    while todo:
        y, x = todo.pop()
        for r, c in ((y-1, x), (y+1, x), (y, x-1), (y, x+1)):
            if 0 <= r < h and 0 <= c < w and mask[r, c] and not selected[r, c]:
                selected[r, c] = True
                todo.append((r, c))
    return selected


def rings(mask):
    """Oriented boundary edges. Land lies to the right in screen coordinates."""
    padded = np.pad(mask, 1)
    outgoing = defaultdict(set)
    sides = (
        (padded[:-2, 1:-1], 0, 0, 1, 0),
        (padded[1:-1, 2:], 1, 0, 1, 1),
        (padded[2:, 1:-1], 1, 1, 0, 1),
        (padded[1:-1, :-2], 0, 1, 0, 0),
    )
    for neighbor, x0, y0, x1, y1 in sides:
        for y, x in np.argwhere(mask & ~neighbor).tolist():
            outgoing[x+x0, y+y0].add((x+x1, y+y1))
    while outgoing:
        start = point = next(iter(outgoing))
        ring = []
        while True:
            choices = outgoing[point]
            if len(choices) > 1 and ring:
                # At a diagonal contact follow the same land cell (right turn).
                x, y = point
                prev_x, prev_y = ring[-1]
                turn = (x - (y-prev_y), y + (x-prev_x))
                end = turn if turn in choices else min(choices)
            else:
                end = min(choices)
            choices.remove(end)
            if not choices:
                del outgoing[point]
            ring.append(point)
            point = end
            if point == start:
                break
        yield ring


def pairs(points):
    return zip(points, points[1:] + points[:1])


def area2(points):
    return sum(x*v - y*u for (x, y), (u, v) in pairs(points))


def simplify(points, tolerance):
    """Iterative Douglas-Peucker for closed polylines, starting with two arcs."""
    points = points + points[:1]
    x, y = points[0]
    far = max(range(1, len(points)-1),
              key=lambda i: (points[i][0]-x)**2 + (points[i][1]-y)**2)
    stack = [(far, len(points)-1), (0, far)]
    result = []
    while stack:
        a, b = stack.pop()
        x, y = points[a]
        dx, dy = points[b][0]-x, points[b][1]-y
        length2 = dx*dx + dy*dy
        split = None
        error = tolerance**2
        for i in range(a+1, b):
            u, v = points[i][0]-x, points[i][1]-y
            t = max(0, min(1, (u*dx + v*dy)/length2)) if length2 else 0
            distance2 = (u-t*dx)**2 + (v-t*dy)**2
            if distance2 > error:
                error = distance2
                split = i
        if split is None:
            result.append(points[a])
        else:
            stack.extend(((split, b), (a, split)))
    return result


def number(x):
    return f"{x:.3f}".rstrip("0").rstrip(".")


def xy(p):
    return f"{number(p[0])} {number(p[1])}"


def polygon(points):
    return "M" + "L".join(map(xy, points)) + "Z"


def rounded(points, radius):
    """SVG path and a sampled copy for the pixel-centre coverage test."""
    def shorten(a, b):
        x, y = a
        dx, dy = b[0]-x, b[1]-y
        f = min(.27, radius / (hypot(dx, dy) or 1))
        return round(x + f*dx, 3), round(y + f*dy, 3)

    commands, samples = [], []
    for i, p in enumerate(points):
        a = shorten(p, points[i-1])
        b = shorten(p, points[(i+1) % len(points)])
        commands.append(("L" if i else "M") + xy(a) + "Q" + xy(p) + " " + xy(b))
        for t in (0, .125, .25, .375, .5, .625, .75, .875, 1):
            samples.append(tuple((1-t)**2*x + 2*(1-t)*t*y + t*t*z
                                 for x, y, z in zip(a, p, b)))
    return "".join(commands) + "Z", samples


def spans(points):
    """Return horizontal bounds of filled pixels using even-odd scanlines."""
    rows = defaultdict(list)
    for (x, y), (u, v) in pairs(points):
        if y > v:
            x, y, u, v = u, v, x, y
        for row in range(ceil(y-.5), ceil(v-.5)):
            cross = x + (row+.5-y)*(u-x)/(v-y)
            rows[row].append(ceil(cross-.5))
    return {y: sorted(xs) for y, xs in rows.items()}


def contours(mask):
    smooth, exact = [], []
    parts = holes = 0
    check = np.zeros_like(mask)
    for ring in rings(mask):
        if area2(ring) > 0:
            parts += 1
        else:
            holes += 1
        # Retain exact corners for the comparison view.
        corners = [p for i, p in enumerate(ring)
                   if (ring[i-1][0] == p[0]) != (ring[(i+1) % len(ring)][0] == p[0])]
        exact.append(polygon(corners))
        ref = spans(corners)
        for y, xs in ref.items():
            for left, right in zip(xs[::2], xs[1::2], strict=True):
                check[y, left:right] ^= True
        # A bevel through the midpoints of pixel edges avoids stair-stepping.
        # Reject simplifications which change ownership of any pixel centre.
        mid = [((x+u)/2, (y+v)/2) for (x, y), (u, v) in pairs(ring)]
        for tol, radius in ((.34, .48), (.25, .32), (.15, .16)):
            vertices = simplify(mid, tol)
            if len(vertices) < 3 or spans(vertices) != ref:
                continue
            path, samples = rounded(vertices, radius)
            if spans(samples) == ref:
                smooth.append(path)
                break
        else:
            smooth.append(polygon(mid))
    if not np.array_equal(check, mask):
        raise ValueError("Vector outline differs from source mask")
    return "".join(smooth), "".join(exact), parts, holes
