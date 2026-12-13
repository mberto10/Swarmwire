"""Light stereo counterpoint for the original Swarmwire score. Standard library only."""
import array
import math
from pathlib import Path
import random
import sys
import wave

SR = 24_000
frames = int(60 * SR)
track = array.array("f", [0.0]) * (frames * 2)
rng = random.Random(4407)


def add(i, v, pan):
    angle = (pan + 1) * math.pi / 4
    track[i * 2] += math.cos(angle) * v
    track[i * 2 + 1] += math.sin(angle) * v


def pluck(at, note, pan, level, duration=0.46, attack=0.004):
    """A rounded attack with a short, slightly inharmonic overtone."""
    hz = 440 * 2 ** ((note - 69) / 12)
    start = round(at * SR)
    for k in range(min(frames - start, round(SR * duration))):
        t = k / SR
        env = min(1.0, t / attack) * (1 - t / duration) ** 4
        p = math.tau * hz * t + 0.32 * (1 - math.exp(-t * 210))
        x = math.sin(p) + math.exp(-t * 24) * (0.32 * math.sin(2.02 * p) + 0.1 * math.sin(3.30 * p))
        add(start + k, level * env * x, pan)


def shift(at, direction, length, level):
    """A soft, band-limited sweep that arrives on a visible change."""
    start = round((at - length * 0.66) * SR)
    low = high = 0.0
    for k in range(round(SR * length)):
        u = k / (SR * length)
        v = rng.uniform(-1, 1)
        high += (0.16 + 0.2 * u) * (v - high)
        low += 0.06 * (high - low)
        envelope = math.sin(math.pi * u) ** 3
        add(start + k, (high - low) * envelope * level, direction * (2 * u - 1))


# The harmony follows the D, B minor, G and A of the existing minute.
# Track each change of direction, leaving the spoken explanation clear.
for at, root in [(0.08, 38), (4.65, 35), (10.45, 31), (15.52, 33),
                 (19.92, 38), (24.92, 35), (29.53, 31), (35.83, 33),
                 (39.77, 35), (43.84, 31), (48.08, 33), (53.73, 38)]:
    pluck(at, root, 0, 0.100, 1.85, 0.012)
    pluck(at, root + 12, 0, 0.034, 0.55)
    pluck(at, root + 31, -0.5 if at < 33 else 0.5, 0.022, 0.18)
for at, direction, length, level in [
    (2.45, .55, .50, .045), (4.76, -.8, .70, .056),
    (8.94, .8, 1.12, .047), (10.95, -.8, .69, .053),
    (14.12, -1, 1.32, .050), (16.88, .6, .48, .050),
    (18.94, 1, .49, .045), (20.88, -.8, .60, .050),
    (22.06, .9, .64, .053), (25.06, -.8, .54, .047),
    (27.33, -.6, .62, .042), (29.31, .9, .48, .041),
    (32.02, -.8, .58, .048), (35.91, .6, .68, .055),
    (40.04, .63, .51, .042), (43.06, -.7, .84, .047),
    (45.72, 1, .85, .052), (47.92, -.6, .61, .045),
    (53.81, .6, .66, .05),
]:
    shift(at, direction, length, 1.55 * level)
for at, key, pan in [
    (2.49, 66, .65), (6.28, 66, -.5), (9.27, 74, .6),
    (11.71, 59, -.55), (12.00, 62, .05), (12.29, 67, .56),
    (15.57, 64, -.65), (17.82, 69, -.08), (19.14, 73, .58),
    (21.79, 74, .25), (22.62, 69, .63), (24.88, 71, .62),
    (26.78, 66, -.76), (27.17, 74, -.72), (28.61, 69, 0),
    (29.45, 71, .54), (29.66, 74, .77),
    (33.28, 71, .04), (34.40, 74, -.28),
    (37.59, 64, -.52), (40.01, 59, -.61), (43.25, 62, .44),
    (45.61, 67, .54), (46.10, 71, .60),
    (48.75, 69, -.68), (49.04, 64, .59),
]:
    pluck(at, key, pan, 0.079, 0.57)
    pluck(at + 0.048, key + 12, pan * 0.5, 0.024, 0.34)

# Pitched transients on the cut, with a much quieter reflection on the other side.
# Give the voice the center and move these sounds toward their on-screen source.
for at, key, side in [
    (4.65, 66, -.86), (10.46, 67, -.72), (16.80, 64, .62),
    (20.88, 66, .75), (24.92, 74, .82), (27.88, 69, -.48),
    (32.06, 67, .72), (35.88, 69, -.69), (37.85, 76, -.81),
    (43.10, 71, .88), (45.03, 67, .78), (48.08, 69, -.72),
    (53.73, 74, .7),
]:
    pluck(at, key, side, .125, .57, .002)
    pluck(at, key + 12, side, .059, .16, .0015)
    pluck(at + .003, key+24, side, .035, .066, .0015)
    pluck(at + .118, key, -side, .042, .81, .009)

# The upper chord tones spread gently across the stereo field.
for at, root, third, fifth in [
    (.04, 38, 66, 69), (4.05, 35, 62, 66), (10.31, 31, 59, 62),
    (15.01, 33, 64, 71), (19.8, 38, 66, 69), (24.03, 35, 62, 66),
    (29.36, 31, 59, 62), (35.31, 33, 64, 71), (39.65, 35, 62, 66),
    (43.73, 31, 59, 62), (48.52, 33, 61, 64), (53.22, 38, 62, 69),
]:
    pluck(at, root - 12, 0, .133, 3.25, .078)
    pluck(at + .18, third, -.92, .051, 4.12, .29)
    pluck(at + .31, fifth, .93, .050, 4.04, .31)
    pluck(at + .48, third - 12, .65, .041, 3.68, .25)
    pluck(at + .68, fifth - 12, -.71, .042, 3.24, .26)

# Leave the resolved chord of the original score alone at the end.
limit = max(map(abs, track))
assert limit < 0.99
samples = array.array("h", (round(x * 32767) for x in track))
if sys.byteorder == "big":
    samples.byteswap()
dest = Path(__file__).resolve().parents[1] / "public" / "persistent" / "accents.wav"
with wave.open(str(dest), "wb") as out:
    out.setparams((2, 2, SR, 0, "NONE", ""))
    out.writeframes(samples.tobytes())
print(f"60s stereo · peak {20 * math.log10(limit):.1f} dBFS")
