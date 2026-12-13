#!/usr/bin/env python3
"""
pogo_extract.py: server-side import of Pokemon GO screen recordings and screenshots through Gemini vision.
"""

from collections import Counter
import threading
import argparse, json, os, re, subprocess, sys, tempfile, time
from pathlib import Path

import gemini_pool

try:
    from PIL import Image
    import requests
except ImportError as e:
    print(f"Missing dependency: {e}")
    sys.exit(1)

NAME_TO_DEX = {
    "Bulbasaur": 1, "Ivysaur": 2, "Venusaur": 3, "Charmander": 4,
    "Charmeleon": 5, "Charizard": 6, "Squirtle": 7, "Wartortle": 8,
    "Blastoise": 9, "Caterpie": 10, "Metapod": 11, "Butterfree": 12,
    "Weedle": 13, "Kakuna": 14, "Beedrill": 15, "Pidgey": 16,
    "Pidgeotto": 17, "Pidgeot": 18, "Rattata": 19, "Raticate": 20,
    "Spearow": 21, "Fearow": 22, "Ekans": 23, "Arbok": 24, "Pikachu": 25,
    "Raichu": 26, "Sandshrew": 27, "Sandslash": 28, "Nidoran": 29,
    "Nidorina": 30, "Nidoqueen": 31, "Nidorino": 33, "Nidoking": 34,
    "Clefairy": 35, "Clefable": 36, "Vulpix": 37, "Ninetales": 38,
    "Jigglypuff": 39, "Wigglytuff": 40, "Zubat": 41, "Golbat": 42,
    "Oddish": 43, "Gloom": 44, "Vileplume": 45, "Paras": 46, "Parasect": 47,
    "Venonat": 48, "Venomoth": 49, "Diglett": 50, "Dugtrio": 51, "Meowth": 52,
    "Persian": 53, "Psyduck": 54, "Golduck": 55, "Mankey": 56, "Primeape": 57,
    "Growlithe": 58, "Arcanine": 59, "Poliwag": 60, "Poliwhirl": 61,
    "Poliwrath": 62, "Abra": 63, "Kadabra": 64, "Alakazam": 65, "Machop": 66,
    "Machoke": 67, "Machamp": 68, "Bellsprout": 69, "Weepinbell": 70,
    "Victreebel": 71, "Tentacool": 72, "Tentacruel": 73, "Geodude": 74,
    "Graveler": 75, "Golem": 76, "Ponyta": 77, "Rapidash": 78, "Slowpoke": 79,
    "Slowbro": 80, "Magnemite": 81, "Magneton": 82, "Farfetchd": 83,
    "Doduo": 84, "Dodrio": 85, "Seel": 86, "Dewgong": 87, "Grimer": 88,
    "Muk": 89, "Shellder": 90, "Cloyster": 91, "Gastly": 92, "Haunter": 93,
    "Gengar": 94, "Onix": 95, "Drowzee": 96, "Hypno": 97, "Krabby": 98,
    "Kingler": 99, "Voltorb": 100, "Electrode": 101, "Exeggcute": 102,
    "Exeggutor": 103, "Cubone": 104, "Marowak": 105, "Hitmonlee": 106,
    "Hitmonchan": 107, "Lickitung": 108, "Koffing": 109, "Weezing": 110,
    "Rhyhorn": 111, "Rhydon": 112, "Chansey": 113, "Tangela": 114,
    "Kangaskhan": 115, "Horsea": 116, "Seadra": 117, "Goldeen": 118,
    "Seaking": 119, "Staryu": 120, "Starmie": 121, "Mr Mime": 122,
    "Scyther": 123, "Jynx": 124, "Electabuzz": 125, "Magmar": 126,
    "Pinsir": 127, "Tauros": 128, "Magikarp": 129, "Gyarados": 130,
    "Lapras": 131, "Ditto": 132, "Eevee": 133, "Vaporeon": 134,
    "Jolteon": 135, "Flareon": 136, "Porygon": 137, "Omanyte": 138,
    "Omastar": 139, "Kabuto": 140, "Kabutops": 141, "Aerodactyl": 142,
    "Snorlax": 143, "Articuno": 144, "Zapdos": 145, "Moltres": 146,
    "Dratini": 147, "Dragonair": 148, "Dragonite": 149, "Mewtwo": 150,
    "Mew": 151, "Chikorita": 152, "Bayleef": 153, "Meganium": 154,
    "Cyndaquil": 155, "Quilava": 156, "Typhlosion": 157, "Totodile": 158,
    "Croconaw": 159, "Feraligatr": 160, "Sentret": 161, "Furret": 162,
    "Hoothoot": 163, "Noctowl": 164, "Ledyba": 165, "Ledian": 166,
    "Spinarak": 167, "Ariados": 168, "Crobat": 169, "Chinchou": 170,
    "Lanturn": 171, "Pichu": 172, "Cleffa": 173, "Igglybuff": 174,
    "Togepi": 175, "Togetic": 176, "Natu": 177, "Xatu": 178, "Mareep": 179,
    "Flaaffy": 180, "Ampharos": 181, "Bellossom": 182, "Marill": 183,
    "Azumarill": 184, "Sudowoodo": 185, "Politoed": 186, "Hoppip": 187,
    "Skiploom": 188, "Jumpluff": 189, "Aipom": 190, "Sunkern": 191,
    "Sunflora": 192, "Yanma": 193, "Wooper": 194, "Quagsire": 195,
    "Espeon": 196, "Umbreon": 197, "Murkrow": 198, "Slowking": 199,
    "Misdreavus": 200, "Unown": 201, "Wobbuffet": 202, "Girafarig": 203,
    "Pineco": 204, "Forretress": 205, "Dunsparce": 206, "Gligar": 207,
    "Steelix": 208, "Snubbull": 209, "Granbull": 210, "Qwilfish": 211,
    "Scizor": 212, "Shuckle": 213, "Heracross": 214, "Sneasel": 215,
    "Teddiursa": 216, "Ursaring": 217, "Slugma": 218, "Magcargo": 219,
    "Swinub": 220, "Piloswine": 221, "Corsola": 222, "Remoraid": 223,
    "Octillery": 224, "Delibird": 225, "Mantine": 226, "Skarmory": 227,
    "Houndour": 228, "Houndoom": 229, "Kingdra": 230, "Phanpy": 231,
    "Donphan": 232, "Porygon2": 233, "Stantler": 234, "Smeargle": 235,
    "Tyrogue": 236, "Hitmontop": 237, "Smoochum": 238, "Elekid": 239,
    "Magby": 240, "Miltank": 241, "Blissey": 242, "Raikou": 243,
    "Entei": 244, "Suicune": 245, "Larvitar": 246, "Pupitar": 247,
    "Tyranitar": 248, "Lugia": 249, "Ho-Oh": 250, "Celebi": 251,
    "Treecko": 252, "Grovyle": 253, "Sceptile": 254, "Torchic": 255,
    "Combusken": 256, "Blaziken": 257, "Mudkip": 258, "Marshtomp": 259,
    "Swampert": 260, "Poochyena": 261, "Mightyena": 262, "Zigzagoon": 263,
    "Linoone": 264, "Wurmple": 265, "Silcoon": 266, "Beautifly": 267,
    "Cascoon": 268, "Dustox": 269, "Lotad": 270, "Lombre": 271,
    "Ludicolo": 272, "Seedot": 273, "Nuzleaf": 274, "Shiftry": 275,
    "Taillow": 276, "Swellow": 277, "Wingull": 278, "Pelipper": 279,
    "Ralts": 280, "Kirlia": 281, "Gardevoir": 282, "Surskit": 283,
    "Masquerain": 284, "Shroomish": 285, "Breloom": 286, "Slakoth": 287,
    "Vigoroth": 288, "Slaking": 289, "Nincada": 290, "Ninjask": 291,
    "Shedinja": 292, "Whismur": 293, "Loudred": 294, "Exploud": 295,
    "Makuhita": 296, "Hariyama": 297, "Azurill": 298, "Nosepass": 299,
    "Skitty": 300, "Delcatty": 301, "Sableye": 302, "Mawile": 303,
    "Aron": 304, "Lairon": 305, "Aggron": 306, "Meditite": 307,
    "Medicham": 308, "Electrike": 309, "Manectric": 310, "Plusle": 311,
    "Minun": 312, "Volbeat": 313, "Illumise": 314, "Roselia": 315,
    "Gulpin": 316, "Swalot": 317, "Carvanha": 318, "Sharpedo": 319,
    "Wailmer": 320, "Wailord": 321, "Numel": 322, "Camerupt": 323,
    "Torkoal": 324, "Spoink": 325, "Grumpig": 326, "Spinda": 327,
    "Trapinch": 328, "Vibrava": 329, "Flygon": 330, "Cacnea": 331,
    "Cacturne": 332, "Swablu": 333, "Altaria": 334, "Zangoose": 335,
    "Seviper": 336, "Lunatone": 337, "Solrock": 338, "Barboach": 339,
    "Whiscash": 340, "Corphish": 341, "Crawdaunt": 342, "Baltoy": 343,
    "Claydol": 344, "Lileep": 345, "Cradily": 346, "Anorith": 347,
    "Armaldo": 348, "Feebas": 349, "Milotic": 350, "Castform": 351,
    "Kecleon": 352, "Shuppet": 353, "Banette": 354, "Duskull": 355,
    "Dusclops": 356, "Tropius": 357, "Chimecho": 358, "Absol": 359,
    "Wynaut": 360, "Snorunt": 361, "Glalie": 362, "Spheal": 363,
    "Sealeo": 364, "Walrein": 365, "Clamperl": 366, "Huntail": 367,
    "Gorebyss": 368, "Relicanth": 369, "Luvdisc": 370, "Bagon": 371,
    "Shelgon": 372, "Salamence": 373, "Beldum": 374, "Metang": 375,
    "Metagross": 376, "Regirock": 377, "Regice": 378, "Registeel": 379,
    "Latias": 380, "Latios": 381, "Kyogre": 382, "Groudon": 383,
    "Rayquaza": 384, "Jirachi": 385, "Deoxys": 386, "Turtwig": 387,
    "Grotle": 388, "Torterra": 389, "Chimchar": 390, "Monferno": 391,
    "Infernape": 392, "Piplup": 393, "Prinplup": 394, "Empoleon": 395,
    "Starly": 396, "Staravia": 397, "Staraptor": 398, "Bidoof": 399,
    "Bibarel": 400, "Kricketot": 401, "Kricketune": 402, "Shinx": 403,
    "Luxio": 404, "Luxray": 405, "Budew": 406, "Roserade": 407,
    "Cranidos": 408, "Rampardos": 409, "Shieldon": 410, "Bastiodon": 411,
    "Burmy": 412, "Wormadam": 413, "Mothim": 414, "Combee": 415,
    "Vespiquen": 416, "Pachirisu": 417, "Buizel": 418, "Floatzel": 419,
    "Cherubi": 420, "Cherrim": 421, "Shellos": 422, "Gastrodon": 423,
    "Ambipom": 424, "Drifloon": 425, "Drifblim": 426, "Buneary": 427,
    "Lopunny": 428, "Mismagius": 429, "Honchkrow": 430, "Glameow": 431,
    "Purugly": 432, "Chingling": 433, "Stunky": 434, "Skuntank": 435,
    "Bronzor": 436, "Bronzong": 437, "Bonsly": 438, "Mime Jr": 439,
    "Happiny": 440, "Chatot": 441, "Spiritomb": 442, "Gible": 443,
    "Gabite": 444, "Garchomp": 445, "Munchlax": 446, "Riolu": 447,
    "Lucario": 448, "Hippopotas": 449, "Hippowdon": 450, "Skorupi": 451,
    "Drapion": 452, "Croagunk": 453, "Toxicroak": 454, "Carnivine": 455,
    "Finneon": 456, "Lumineon": 457, "Mantyke": 458, "Snover": 459,
    "Abomasnow": 460, "Weavile": 461, "Magnezone": 462, "Lickilicky": 463,
    "Rhyperior": 464, "Tangrowth": 465, "Electivire": 466, "Magmortar": 467,
    "Togekiss": 468, "Yanmega": 469, "Leafeon": 470, "Glaceon": 471,
    "Gliscor": 472, "Mamoswine": 473, "Porygon-Z": 474, "Gallade": 475,
    "Probopass": 476, "Dusknoir": 477, "Froslass": 478, "Rotom": 479,
    "Uxie": 480, "Mesprit": 481, "Azelf": 482, "Dialga": 483, "Palkia": 484,
    "Heatran": 485, "Regigigas": 486, "Giratina": 487, "Cresselia": 488,
    "Phione": 489, "Manaphy": 490, "Darkrai": 491, "Shaymin": 492,
    "Arceus": 493, "Victini": 494, "Snivy": 495, "Servine": 496,
    "Serperior": 497, "Tepig": 498, "Pignite": 499, "Emboar": 500,
    "Oshawott": 501, "Dewott": 502, "Samurott": 503, "Patrat": 504,
    "Watchog": 505, "Lillipup": 506, "Herdier": 507, "Stoutland": 508,
    "Purrloin": 509, "Liepard": 510, "Pansage": 511, "Simisage": 512,
    "Pansear": 513, "Simisear": 514, "Panpour": 515, "Simipour": 516,
    "Munna": 517, "Musharna": 518, "Pidove": 519, "Tranquill": 520,
    "Unfezant": 521, "Blitzle": 522, "Zebstrika": 523, "Roggenrola": 524,
    "Boldore": 525, "Gigalith": 526, "Woobat": 527, "Swoobat": 528,
    "Drilbur": 529, "Excadrill": 530, "Audino": 531, "Timburr": 532,
    "Gurdurr": 533, "Conkeldurr": 534, "Tympole": 535, "Palpitoad": 536,
    "Seismitoad": 537, "Throh": 538, "Sawk": 539, "Sewaddle": 540,
    "Swadloon": 541, "Leavanny": 542, "Venipede": 543, "Whirlipede": 544,
    "Scolipede": 545, "Cottonee": 546, "Whimsicott": 547, "Petilil": 548,
    "Lilligant": 549, "Basculin": 550, "Sandile": 551, "Krokorok": 552,
    "Krookodile": 553, "Darumaka": 554, "Darmanitan": 555, "Maractus": 556,
    "Dwebble": 557, "Crustle": 558, "Scraggy": 559, "Scrafty": 560,
    "Sigilyph": 561, "Yamask": 562, "Cofagrigus": 563, "Tirtouga": 564,
    "Carracosta": 565, "Archen": 566, "Archeops": 567, "Trubbish": 568,
    "Garbodor": 569, "Zorua": 570, "Zoroark": 571, "Minccino": 572,
    "Cinccino": 573, "Gothita": 574, "Gothorita": 575, "Gothitelle": 576,
    "Solosis": 577, "Duosion": 578, "Reuniclus": 579, "Ducklett": 580,
    "Swanna": 581, "Vanillite": 582, "Vanillish": 583, "Vanilluxe": 584,
    "Deerling": 585, "Sawsbuck": 586, "Emolga": 587, "Karrablast": 588,
    "Escavalier": 589, "Foongus": 590, "Amoonguss": 591, "Frillish": 592,
    "Jellicent": 593, "Alomomola": 594, "Joltik": 595, "Galvantula": 596,
    "Ferroseed": 597, "Ferrothorn": 598, "Klink": 599, "Klang": 600,
    "Klinklang": 601, "Tynamo": 602, "Eelektrik": 603, "Eelektross": 604,
    "Elgyem": 605, "Beheeyem": 606, "Litwick": 607, "Lampent": 608,
    "Chandelure": 609, "Axew": 610, "Fraxure": 611, "Haxorus": 612,
    "Cubchoo": 613, "Beartic": 614, "Cryogonal": 615, "Shelmet": 616,
    "Accelgor": 617, "Stunfisk": 618, "Mienfoo": 619, "Mienshao": 620,
    "Druddigon": 621, "Golett": 622, "Golurk": 623, "Pawniard": 624,
    "Bisharp": 625, "Bouffalant": 626, "Rufflet": 627, "Braviary": 628,
    "Vullaby": 629, "Mandibuzz": 630, "Heatmor": 631, "Durant": 632,
    "Deino": 633, "Zweilous": 634, "Hydreigon": 635, "Larvesta": 636,
    "Volcarona": 637, "Cobalion": 638, "Terrakion": 639, "Virizion": 640,
    "Tornadus": 641, "Thundurus": 642, "Reshiram": 643, "Zekrom": 644,
    "Landorus": 645, "Kyurem": 646, "Keldeo": 647, "Meloetta": 648,
    "Genesect": 649,
}

def _ffmpeg_reason(stderr, limit=600):
    """The cause is at the END of ffmpeg's stderr; the start is only the version banner and build flags."""
    skip = ("ffmpeg version", "built with", "configuration:", "lib")
    lines = [l for l in str(stderr or "").splitlines() if l.strip() and not l.strip().startswith(skip)]
    return " | ".join(lines)[-limit:] or "no error text from ffmpeg"


def _run_ffmpeg_extract(video_path, output_dir, vf_filter, vfr_mode=False):
    cmd = ["ffmpeg", "-i", str(video_path), "-vf", vf_filter]
    if vfr_mode:
        cmd += ["-vsync", "vfr", "-frame_pts", "1"]
    cmd.append(str(output_dir / "frame_%04d.png"))
    print(f"[Extract] Running: {' '.join(cmd)}")
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        why = _ffmpeg_reason(result.stderr)
        print(f"[Extract] ffmpeg stderr (tail): {why}")
        raise RuntimeError(f"ffmpeg failed: {why}")
    return sorted(output_dir.glob("frame_*.png"))


_STATS_CACHE = {}


def _frame_stats(path, size=24):
    """(grayscale fingerprint, sharpness) from ONE decode of the frame, cached by path. The
    fingerprint is a small thumbnail used as a cheap perceptual hash; sharpness is the mean edge
    strength of a 192 px copy (higher = crisper, lower = motion blur or a half-faded transition)."""
    from PIL import ImageFilter, ImageStat
    key = (str(path), size)
    hit = _STATS_CACHE.get(key)
    if hit is None:
        img = Image.open(path).convert("L")
        mid = img.resize((192, max(1, int(192 * img.height / img.width))))
        sharp = ImageStat.Stat(mid.filter(ImageFilter.FIND_EDGES)).mean[0]
        hit = (list(img.resize((size, size)).getdata()), sharp)
        _STATS_CACHE[key] = hit
    return hit


def _frame_signature(path, size=24):
    """Small grayscale thumbnail used as a cheap perceptual fingerprint."""
    return _frame_stats(path, size)[0]


def _sharpness(path, size=24):
    return _frame_stats(path, size)[1]


def dedupe_similar_frames(frames, threshold=4.0, sig_size=24):
    """Collapse runs of near-identical frames to ONE frame each, the crispest of the run.

    Fixed-fps sampling of a slow scroll/pan produces many consecutive frames that show almost the
    same content. Feeding all of them to Gemini multiplies batch count (and API quota use) for zero
    extra information. A new run starts when a frame's mean per-pixel grayscale difference against
    the run's first frame reaches `threshold` (0-255 scale). Within a run the frame with the highest
    sharpness is kept (ties go to the later frame, which is the settled one), so a read is not made
    on the blurred or half-faded frame that happened to come first.
    """
    if len(frames) <= 1:
        return frames
    if threshold <= 0:
        # A mean absolute difference is never below 0, so every frame would open its own run and be kept as it is: the answer is known without
        # decoding and thumbnailing every frame (about 3.5 min on a 30 min recording; the appraisal path calls with threshold 0).
        return list(frames)
    runs = [[frames[0]]]
    ref_sig = _frame_signature(frames[0], sig_size)
    for f in frames[1:]:
        sig = _frame_signature(f, sig_size)
        diff = sum(abs(a - b) for a, b in zip(sig, ref_sig)) / len(sig)
        if diff >= threshold:
            runs.append([f])
            ref_sig = sig
        else:
            runs[-1].append(f)
    kept = []
    for run in runs:
        if len(run) == 1:
            kept.append(run[0])
            continue
        try:
            scores = [_sharpness(f) for f in run]
        except Exception:
            kept.append(run[0])
            continue
        best = max(range(len(run)), key=lambda i: (round(scores[i], 3), i))
        kept.append(run[best])
    return kept


def plan_batches(sigs, sizes, max_frames, budget, lookback=2, min_frames=4, ratio=2.5):
    """Groups frame indexes into batches, avoiding a cut through the middle of a screen.

    A batch is cut when it is full. The cut slides back (up to `lookback` frames) only to a visual
    jump at least `ratio` times bigger than the jump at the natural cut, i.e. a clear change of
    screen, so the frames of one Pokemon's detail screen tend to share a request. Sliding is
    deliberately rare: every frame moved back makes batches shorter and the request count larger."""
    n = len(sigs)

    def jump(i):  # change between frame i-1 and i
        return sum(abs(a - b) for a, b in zip(sigs[i], sigs[i - 1])) / max(1, len(sigs[i]))

    batches, start = [], 0
    while start < n:
        end, total = start, 0
        while end < n and end - start < max_frames and (end == start or total + sizes[end] <= budget):
            total += sizes[end]
            end += 1
        if end < n and end - start > min_frames:
            lo = max(start + min_frames, end - lookback)
            cand = max(range(lo, end), key=lambda i: (jump(i), i))
            if jump(cand) > ratio * max(jump(end), 1e-9):
                end = cand
        batches.append(list(range(start, end)))
        start = end
    return batches


TONEMAP_CHAIN = (
    "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,"
    "tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=full,format=rgb24"
)
# Same chain, but the downscale to 1080 px wide happens inside the first zscale step. Gemini only
# ever sees the 1080 px copy, so tone-mapping a 4K frame in 32-bit float first (4x the pixels) is
# wasted work; the measured/native path keeps the full-size chain above.
TONEMAP_CHAIN_1080 = TONEMAP_CHAIN.replace("zscale=t=linear:npl=100", "zscale=w=1080:h=-2:t=linear:npl=100", 1)
HDR_TRANSFERS = {"smpte2084", "arib-std-b67", "smpte428", "bt2020-10", "bt2020-12"}


def _probe_colour(video_path):
    """Return the stream's colour transfer characteristic, or '' if unknown."""
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0",
             "-show_entries", "stream=color_transfer,color_primaries,color_space",
             "-of", "default=nw=1:nk=1", str(video_path)],
            capture_output=True, text=True, timeout=30)
        vals = [v.strip().lower() for v in out.stdout.split() if v.strip()]
        print(f"[Extract] Source colour tags: {vals or ['unknown']}")
        return vals
    except Exception as e:
        print(f"[Extract] ffprobe colour probe failed ({e}) \u2014 assuming SDR")
        return []


# Scene-cut detection is meant for hard cuts. A screen recording of someone scrolling a list has almost none, so the scene filter returns
# anything from 0 to a handful of frames, however long the video is (a 464 MB recording gave 2 frames and 4 Pokemon, because the fixed-fps
# fallback only fired at exactly 0). The scene pass is trusted only when it found at least one frame per SCENE_SECONDS_PER_FRAME seconds of
# video, and never fewer than SCENE_MIN_FRAMES; otherwise fixed-fps sampling runs (its frames still go through the near-duplicate dedup).
SCENE_MIN_FRAMES = 10
SCENE_SECONDS_PER_FRAME = 4


def _probe_duration(video_path):
    """Return the video's length in seconds, or None if it cannot be probed."""
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=nw=1:nk=1", str(video_path)],
            capture_output=True, text=True, timeout=30)
        d = float(out.stdout.strip().split()[0])
        return d if d > 0 else None
    except Exception:
        return None


def _scene_frames_needed(duration):
    """Fewest scene-detect frames a video of this length must give for the scene pass to be trusted."""
    return max(SCENE_MIN_FRAMES, int((duration or 0) / SCENE_SECONDS_PER_FRAME))


def _frame_peak_luma(path):
    """Brightest pixel in a frame, 0-255."""
    try:
        return Image.open(path).convert("L").getextrema()[1]
    except Exception:
        return None


def extract_frames(video_path, output_dir, fps=6, scene_detect=False, scene_threshold=0.3,
                   native=False, dedupe_threshold=4.0, dedupe_size=24):
    """Extract frames from video using ffmpeg.

    Scene-cut detection (select=gt(scene,N)) is tuned for hard cuts in
    filmed/edited video. A phone screen recording of someone smoothly
    panning/scrolling through a list rarely crosses that scene-score
    threshold at all, so it can legitimately extract 0 frames. When that
    happens, fall back to fixed-fps sampling instead of failing outright.

    native=True skips the 1080px rescale. The rescale exists to keep Gemini
    payloads small, but it is pure loss for anything MEASURED off the frame:
    it resamples every bar edge, and on a recording narrower than 1080 it
    upscales, inventing soft edges that were never captured. Frames sent to
    Gemini are downscaled later (image_to_base64_jpeg), so the payload saving
    is kept without paying for it in precision.

    HDR TONE-MAPPING is the important part for measurement. A modern phone
    screen recording is BT.2100 PQ. Decoding it as if it were BT.709 \u2014 which
    is what ffmpeg does by default \u2014 leaves the PQ code values in place, and
    PQ puts diffuse white at roughly 0.51 of full scale. The result is a frame
    whose BRIGHTEST pixel is about 137/255: a white card lands on 129, and a
    saturated gold progress bar on (130,129,125). That is one luminance level
    and five chroma levels of signal \u2014 no threshold, colour or structural,
    can recover a bar edge from it, and every measurement taken from such a
    frame is noise. out_range=full does NOT fix this; it addresses limited vs
    full range, a different and much smaller distortion.

    Both paths also force out_range=full, which handles the ordinary
    limited-range (16-235) case.
    """
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    scale = "scale=iw:ih:out_range=full" if native else "scale=1080:-1:out_range=full"
    tags = _probe_colour(video_path)
    hdr = any(t in HDR_TRANSFERS for t in tags)
    chain = TONEMAP_CHAIN if native else TONEMAP_CHAIN_1080
    if hdr:
        print("[Extract] HDR source detected \u2014 tone-mapping to BT.709 before measuring")
        scale = f"{chain},{scale}"

    def _extract(vf, vfr=False):
        """Run ffmpeg; if the tone-map chain is unavailable, retry without it."""
        try:
            return _run_ffmpeg_extract(video_path, output_dir, vf, vfr_mode=vfr)
        except RuntimeError:
            if chain not in vf:
                raise
            print("[Extract] tone-map filter unavailable (no libzimg?) \u2014 "
                  "retrying without it; measurement accuracy will suffer")
            return _run_ffmpeg_extract(
                video_path, output_dir, vf.replace(chain + ",", ""),
                vfr_mode=vfr)

    if scene_detect:
        frames = _extract(f"select=gt(scene\\,{scene_threshold}),{scale}", vfr=True)
        print(f"[Extract] Scene-detect extracted {len(frames)} frames")
        duration = _probe_duration(video_path)
        needed = _scene_frames_needed(duration)
        if frames and len(frames) >= needed:
            _warn_if_crushed(frames)
            deduped = dedupe_similar_frames(frames, dedupe_threshold, dedupe_size)
            print(f"[Extract] {len(deduped)} frames remain after near-duplicate dedup")
            return deduped
        if frames:
            print(f"[Extract] Scene-detect found only {len(frames)} frames"
                  + (f" for a {duration:.0f}-second video" if duration else "")
                  + f" (needs at least {needed}, threshold={scene_threshold}) "
                  f"\u2014 falling back to fixed fps={fps} sampling")
        else:
            print(f"[Extract] Scene-detect found 0 frames (threshold={scene_threshold}) "
                  f"\u2014 falling back to fixed fps={fps} sampling")

    frames = _extract(f"fps={fps},{scale}")
    print(f"[Extract] Extracted {len(frames)} frames"
          + (" at native resolution" if native else ""))
    _warn_if_crushed(frames)
    deduped = dedupe_similar_frames(frames, dedupe_threshold, dedupe_size)
    print(f"[Extract] {len(deduped)} frames remain after near-duplicate dedup")
    return deduped


def _warn_if_crushed(frames):
    """Flag frames whose whole tonal range is compressed into the bottom half.

    A screen recording contains a white UI, so the peak should sit near 255.
    A peak around 137 means PQ code values reached the PNG untouched and the
    frame carries almost no measurable contrast. Saying so explicitly beats
    letting the bar readers fail with a threshold error, which is the wrong
    place to look.
    """
    if not frames:
        return
    peaks = [p for p in (_frame_peak_luma(f) for f in frames[:5]) if p is not None]
    if not peaks:
        return
    peak = max(peaks)
    print(f"[Extract] Peak luminance across sampled frames: {peak}/255")
    if peak < 200:
        print(f"[Extract] WARNING: frames are tonally crushed (peak {peak}). A screen "
              "recording should peak near 255. This is what an untone-mapped HDR "
              "decode looks like, and bar measurement cannot work on it.")


def detect_mega_dots(path):
    """Mega Level dots under each MEGA EVOLVE button, measured from pixels.

    The dots are small round icons in an evenly spaced row: grey when the level
    is not reached, coloured (saturated) when it is. Text OCR cannot see them, so
    the model is told these measurements instead of reading them itself.
    Returns [{"filled": n, "total": m}, ...] top to bottom, [] when none.
    A dot hidden behind an on-screen button is simply not counted in `total`.
    """
    try:
        import cv2
    except ImportError:
        return []  # optional dependency: without it the model reads the dots itself
    img = cv2.imread(path)
    if img is None:
        return []
    h, w = img.shape[:2]
    g = cv2.medianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), 5)
    circles = cv2.HoughCircles(g, cv2.HOUGH_GRADIENT, dp=1.2, minDist=int(0.045 * w),
                               param1=100, param2=28, minRadius=int(0.018 * w), maxRadius=int(0.033 * w))
    if circles is None:
        return []
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    pts = [(int(x), int(y), int(r)) for x, y, r in circles[0] if y > h * 0.35]
    rows = []
    for x, y, r in sorted(pts, key=lambda c: c[1]):
        for row in rows:
            if abs(row[0][1] - y) <= 0.004 * h and abs(row[0][2] - r) <= 3:
                row.append((x, y, r))
                break
        else:
            rows.append([(x, y, r)])
    out = []
    for row in rows:
        row.sort()
        if len(row) < 3:
            continue
        gaps = [b[0] - a[0] for a, b in zip(row, row[1:])]
        med = sorted(gaps)[len(gaps) // 2]
        if med < 1.6 * row[0][2] or any(abs(g_ - med) > 0.2 * med for g_ in gaps):
            continue  # not an evenly spaced row of icons
        filled = 0
        for x, y, r in row:
            ring = hsv[max(0, y - r + 4):y + r - 4, max(0, x - r + 4):x + r - 4]
            if ring.size and float(ring[..., 1].mean()) > 40:
                filled += 1
        out.append({"filled": filled, "total": len(row), "y": row[0][1]})
    return out


def detect_gender(path, why=None, info=None):
    """Gender icon (male / female symbol right of the name and HP bar) measured from pixels.

    The symbol is a few dozen pixels wide and the models misread it (a male read as female on the
    same screen across runs), so it is classified from its shape: the male symbol carries its arrow
    in the upper-right corner; the female symbol carries a cross at the bottom centre. Positioned
    from the pale-green HP bar, which sits level with it. Returns "M", "F" or None (no icon on the
    frame, partly hidden, or not clearly one or the other)."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        if why is not None: why.append("no_cv2")
        return None
    img = cv2.imread(path)
    if img is None:
        if why is not None: why.append("unreadable")
        return None
    h0, w0 = img.shape[:2]
    img = cv2.resize(img, (1080, max(1, int(h0 * 1080 / w0))))
    h, w = img.shape[:2]
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    green = ((hsv[..., 0] > 60) & (hsv[..., 0] < 90) & (hsv[..., 1] > 40) & (hsv[..., 2] > 180)).astype(np.uint8)
    rows = [y for y in range(h) if green[y].sum() > 0.35 * w]
    if not rows:
        if why is not None: why.append("no_bar")
        return None
    bar_y = rows[len(rows) // 2]
    xs = np.where(green[bar_y] > 0)[0]
    if xs.size == 0:
        if why is not None: why.append("no_bar")
        return None
    right = int(xs.max())
    x0, x1 = right + int(0.08 * w), min(w, right + int(0.21 * w))
    y0, y1 = max(0, bar_y - int(0.06 * w)), min(h, bar_y + int(0.06 * w))
    if x1 - x0 < 40 or y1 - y0 < 40:
        if why is not None: why.append("window")
        return None
    gray = cv2.cvtColor(img[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY)
    # Ink = clearly darker than the card behind the symbol. Relative to the window's own background
    # (not a fixed level) because tone-mapped video frames are paler than phone screenshots.
    bg = float(np.median(gray))
    if info is not None:
        info.update({"bg": round(bg, 1), "min": int(gray.min()), "bar_y": int(bar_y), "right": int(right), "w": int(w), "h": int(h)})
    ink = (gray < min(215.0, bg - 28.0)).astype(np.uint8)
    if ink.sum() < 150:
        if why is not None: why.append("no_ink")
        return None
    ys_, xs_ = np.where(ink > 0)
    bx0, bx1, by0, by1 = xs_.min(), xs_.max(), ys_.min(), ys_.max()
    bw, bh = bx1 - bx0 + 1, by1 - by0 + 1
    if not (0.03 * w <= bw <= 0.09 * w and 0.6 <= bw / bh <= 1.25):
        if why is not None: why.append("bad_box")
        return None
    if by0 == 0 or by1 == ink.shape[0] - 1 or bx0 == 0 or bx1 == ink.shape[1] - 1:
        if why is not None: why.append("touches_window")
        return None  # touches the search window: something else, or clipped
    box = ink[by0:by1 + 1, bx0:bx1 + 1]
    gy, gx = box.shape[0] / 3.0, box.shape[1] / 3.0

    def cell(r, c):
        part = box[int(r * gy):int((r + 1) * gy), int(c * gx):int((c + 1) * gx)]
        return float(part.mean()) if part.size else 0.0

    top_left, top_right, bottom_mid = cell(0, 0), cell(0, 2), cell(2, 1)
    # Male: the circle sits low-left and the arrow fills the top-right, so the top-left cell is
    # nearly empty. Female: the circle fills the top (top-left is inked) over a stem and cross.
    if top_left < 0.2 and top_right >= 0.45:
        return "M"
    if top_left >= 0.25 and bottom_mid >= 0.4:
        return "F"
    if why is not None: why.append("unclear")
    return None


def find_pokemon_name(text):
    """Find first known Pokemon name in text."""
    lines = text.split("\n")[:15]
    for line in lines:
        clean = line.strip()
        if len(clean) < 3 or len(clean) > 25:
            continue
        lower = clean.lower()
        for name, dex in NAME_TO_DEX.items():
            if name.lower() in lower:
                return name
        words = lower.split()
        for i in range(len(words)):
            for j in range(i + 1, min(i + 4, len(words) + 1)):
                phrase = " ".join(words[i:j])
                for name, dex in NAME_TO_DEX.items():
                    if name.lower() == phrase:
                        return name
    return None


_NAME_LOWER = None
_POSITIVE_FLAGS = ("favorite",)  # a missed heart is likelier than an invented one, so any sighting that shows it wins


def _all_species_names():
    """Every species the game has (dex 1-1025), lowercase -> display name. NAME_TO_DEX stops at Gen 5, and a
    name missing from the table gets "corrected" to its nearest neighbour (Meltan -> Metang, Cursola -> Corsola,
    Wiglett -> Diglett, Wugtrio -> Dugtrio), so the full list comes from pokemon-mechanics.js (DEX_NAMES)."""
    names = {n.lower(): n for n in NAME_TO_DEX}
    try:
        js = (Path(__file__).resolve().parent / "pokemon-mechanics.js").read_text(encoding="utf-8")
        start = js.index("DEX_NAMES")
        end = js.index("};", start)
        for _dex, nm in re.findall(r'(\d+)\s*:\s*"([^"]+)"', js[start:end]):
            names.setdefault(nm.lower(), nm)
    except (OSError, ValueError) as e:
        print(f"[Clean] WARNING: could not read the full species list from pokemon-mechanics.js ({e}); "
              "names past Gen 5 may be rewritten to older species")
    return names


def canonical_name(name):
    """Fixes OCR near-misses in a species name ("Sheigon" -> "Shelgon"). A name that already is, or
    contains, a known species (forms such as "Alolan Raichu") is left alone; so is anything with no
    close match, because the species table is not exhaustive. Returns (name, changed)."""
    global _NAME_LOWER
    if not name or not isinstance(name, str):
        return name, False
    if _NAME_LOWER is None:
        _NAME_LOWER = _all_species_names()
    low = name.strip().lower()
    if low in _NAME_LOWER:
        return _NAME_LOWER[low], _NAME_LOWER[low] != name
    words = low.replace("-", " ").split()
    if any(w in _NAME_LOWER for w in words):
        return name, False
    import difflib
    best = difflib.get_close_matches(low, list(_NAME_LOWER), n=1, cutoff=0.82)
    # A species whose table entry carries a form suffix ("Dudunsparce-two-segment") is a known species under its plain name:
    # it must not be "corrected" to a look-alike (Dunsparce). "Zygarde" -> "Zygarde-50" stays, that is the same species.
    if best and any(k.startswith(low + "-") for k in _NAME_LOWER) and not best[0].startswith(low + "-"):
        return name, False
    if best:
        return _NAME_LOWER[best[0]], True
    return name, False


def normalize_type(value):
    """"NORMAL / FLYING" and "normal/flying" both become "Normal / Flying"."""
    if not isinstance(value, str) or not value.strip():
        return value
    return " / ".join(part.strip().title() for part in re.split(r"\s*[/,]\s*", value.strip()) if part.strip())


_KG = re.compile(r"^\d{1,4}(?:\.\d{1,2})?\s?kg$", re.I)
_M = re.compile(r"^\d{1,2}(?:\.\d{1,2})?\s?m$", re.I)


def fix_units(it):
    """Weight is kilograms and height is metres. A weight that reads like a height (and the reverse) is a
    field mix-up: swap it when the other field is empty, otherwise drop it. Anything that is not a plausible
    number with its unit is dropped rather than imported."""
    w, h = it.get("weight"), it.get("height")
    w = w.strip() if isinstance(w, str) else w
    h = h.strip() if isinstance(h, str) else h
    if isinstance(w, str) and _M.match(w) and not _KG.match(w):
        if h in (None, ""):
            h = w
        w = None
    if isinstance(h, str) and _KG.match(h) and not _M.match(h):
        if w in (None, ""):
            w = h
        h = None
    it["weight"] = w if isinstance(w, str) and _KG.match(w) else None
    it["height"] = h if isinstance(h, str) and _M.match(h) else None
    return it


_SIZE_DATA = None
_DEX_BY_NAME = None
_REGION_WORDS = {"alolan": "alola", "galarian": "galarian", "hisuian": "hisuian", "paldean": "paldea"}
SIZE_HEIGHT_SLACK = 1.10   # a height may sit this far outside the game's own smallest/tallest value before it is suspect
SIZE_WEIGHT_RANGE = (0.15, 6.0)   # a weight is suspect outside this multiple of the species' Pokedex weight


def _load_size_tables():
    """SIZE_DATA and the dex-number table from pokemon-mechanics.js (the only size data in the repo); ({}, {}) when unreadable."""
    global _SIZE_DATA, _DEX_BY_NAME
    if _SIZE_DATA is None:
        _SIZE_DATA, _DEX_BY_NAME = {}, {}
        try:
            js = (Path(__file__).resolve().parent / "pokemon-mechanics.js").read_text(encoding="utf-8")
            a = js.index("const SIZE_DATA = ") + len("const SIZE_DATA = ")
            _SIZE_DATA = json.loads(js[a:js.index(";\n", a)])
            start = js.index("const DEX_NAMES")
            for dex, nm in re.findall(r'(\d+)\s*:\s*"([^"]+)"', js[start:js.index("};", start)]):
                _DEX_BY_NAME.setdefault(nm.lower(), int(dex))
        except (OSError, ValueError) as e:
            print(f"[Clean] WARNING: no size data for the weight/height check ({e})")
    return _SIZE_DATA, _DEX_BY_NAME


def _size_row(name):
    size, dexes = _load_size_tables()
    low = str(name or "").strip().lower()
    form = ""
    words = low.split()
    if words and words[0] in _REGION_WORDS:
        form, low = _REGION_WORDS[words[0]], " ".join(words[1:])
    dex = dexes.get(low)
    if dex is None:
        return None
    return (form and size.get("%d_%s" % (dex, form))) or size.get(str(dex))


def size_suspect(rec):
    """True when the record's weight or height cannot belong to its species: outside a generous range around the species'
    Pokedex size (heights: the game's smallest and tallest value +-10%; weights: 0.15x to 6x the Pokedex weight). False when it is
    plausible or the species / value is unknown. Only flags; nothing is changed or removed."""
    row = _size_row(rec.get("name"))
    if not row:
        return False
    base_h, base_w, xxs_lo, xxl_up = row[0], row[1], row[2], row[7]
    mh = _M.match(rec["height"].strip()) if isinstance(rec.get("height"), str) else None
    mw = _KG.match(rec["weight"].strip()) if isinstance(rec.get("weight"), str) else None
    if mh:
        h = float(re.sub(r"[^0-9.]", "", rec["height"]))
        if h < xxs_lo / SIZE_HEIGHT_SLACK or h > xxl_up * SIZE_HEIGHT_SLACK:
            return True
    if mw:
        w = float(re.sub(r"[^0-9.]", "", rec["weight"]))
        if w < base_w * SIZE_WEIGHT_RANGE[0] or w > base_w * SIZE_WEIGHT_RANGE[1]:
            return True
    return False


def flag_size_suspect(records):
    """Sets sizeSuspect true on every record with an implausible weight/height for its species. Returns how many."""
    n = 0
    for rec in records:
        if isinstance(rec, dict) and size_suspect(rec):
            rec["sizeSuspect"] = True
            n += 1
    return n


def clean_video_items(items):
    """Post-processing of model output: snap species names, normalise type casing."""
    fixed = 0
    for it in items:
        if not isinstance(it, dict):
            continue
        new, changed = canonical_name(it.get("name"))
        if changed:
            print(f"[Clean] name {it.get('name')!r} -> {new!r}")
            it["name"], fixed = new, fixed + 1
        if it.get("type"):
            it["type"] = normalize_type(it["type"])
        fix_units(it)
    return fixed


def _row_label(rec):
    """Name plus the CP/HP that are known, for the dropped-row log: 'Turtwig CP 648 HP 95', 'Psyduck HP 102', 'Eevee'."""
    if not isinstance(rec, dict):
        return str(rec)
    bits = [str(rec.get("name"))]
    if rec.get("cp") is not None:
        bits.append(f"CP {rec.get('cp')}")
    if rec.get("hp") is not None:
        bits.append(f"HP {rec.get('hp')}")
    return " ".join(bits)


def merge_duplicate_sightings(collected, merge_key):
    """Same name + CP (merge_key) across batches is one Pokemon: the first sighting stays, later ones only backfill its nulls.
    Each folded sighting is named in the run log."""
    seen = {}
    order = []
    for item in collected:
        if not item or not item.get("name"):
            continue
        key = merge_key(item)
        if key not in seen:
            seen[key] = dict(item)
            order.append(key)
        else:
            prev = seen[key]
            print(f"[Dropped] batch duplicate: {_row_label(item)} merged into {_row_label(prev)} (same key {key!r})")
            for k, v in item.items():
                if prev.get(k) is None and v is not None:
                    prev[k] = v
                elif k in _POSITIVE_FLAGS and v is True:
                    prev[k] = True
    return [seen[k] for k in order]


def absorb_cpless(records):
    """A detail screen whose CP was hidden (scrolling, a sheet sliding over the header) is keyed
    differently from the clear read of the same Pokemon and would show up twice. A CP-less record
    is folded into the one record of the same species and HP that has a CP, only when that match is
    unique and nothing else the two share disagrees (weight, height, moves)."""
    kept, dropped = list(records), 0
    for rec in list(records):
        if rec.get("cp") is not None or rec.get("hp") is None:
            continue
        cands = [o for o in kept if o is not rec and o.get("cp") is not None
                 and str(o.get("name")).lower() == str(rec.get("name")).lower() and o.get("hp") == rec.get("hp")]
        if len(cands) != 1:
            continue
        tgt = cands[0]
        if any(rec.get(k) is not None and tgt.get(k) is not None and rec.get(k) != tgt.get(k)
               for k in ("weight", "height", "fastMove", "chargeMove1", "chargeMove2")):
            continue
        for k, v in rec.items():
            if tgt.get(k) is None and v is not None:
                tgt[k] = v
            elif k in _POSITIVE_FLAGS and v is True:
                tgt[k] = True
        kept.remove(rec)
        dropped += 1
        print(f"[Dropped] absorb_cpless: {_row_label(rec)} folded into {_row_label(tgt)}")
    return kept, dropped


_IDENTITY_FIELDS = ("weight", "height", "gender", "type", "fastMove", "chargeMove1", "chargeMove2")


def drop_sparse(records):
    """A sighting with no CP, no HP, no candy count and at most two identifying fields is not
    something a roster entry can be built from, and is how a species the player never owned gets in
    (an evolution preview or a move list read as a Pokemon). Dropped, with a note in the log."""
    kept, dropped = [], []
    for rec in records:
        ident = sum(1 for k in _IDENTITY_FIELDS if rec.get(k) is not None)
        if rec.get("cp") is None and rec.get("hp") is None and rec.get("candy") is None and ident <= 2:
            dropped.append(rec.get("name"))
            print(f"[Dropped] drop_sparse: {_row_label(rec)} (no CP/HP/candy, {ident} identifying field(s))")
        else:
            kept.append(rec)
    return kept, dropped


_SCALAR_KEYS = ("cp", "hp", "weight", "height")
_FLAG_KEYS = ("favorite", "lucky", "shadow", "dynamax", "gigantamax", "shiny", "shinyIcon", "costume", "background", "evolveButton", "cpCovered")
# Max Move levels sit below the fold of a detail card, so one frame of a Pokemon shows them and the others do not (or show an
# older, lower number mid-scroll). The merged record carries the highest level seen in any frame, never a lower one.
_MAX_LEVEL_KEYS = ("maxAttackLevel", "maxGuardLevel", "maxSpiritLevel")


def _vote(values):
    """Most common non-null value; ties go to the earliest reading."""
    vals = [v for v in values if v is not None and v != ""]
    if not vals:
        return None
    counts = {}
    for v in vals:
        counts.setdefault(json.dumps(v, sort_keys=True), [0, v])[0] += 1
    return max(counts.values(), key=lambda c: c[0])[1]


def merge_frames(seq, max_gap=4):
    """Turns per-frame readings [(frame_number, item), ...] into one record per Pokemon.

    Frames belong to the same Pokemon when the species matches, they are within `max_gap` frames of
    each other and nothing they both show disagrees (CP, HP, weight, height). Two Pokemon of one
    species with different CP/HP/size therefore stay apart even on adjacent frames, which is the case
    a model merging frames on its own gets wrong. Each field is then decided by a vote across the
    group's frames; true flags win (a missed icon is likelier than an invented one)."""
    groups = []
    for gidx, it in sorted(seq, key=lambda p: p[0]):
        if not isinstance(it, dict) or not it.get("name"):
            continue
        name = str(it["name"]).strip().lower()
        target = None
        for g in reversed(groups[-4:]):
            if g["name"] != name or gidx - g["last"] > max_gap:
                continue
            if all(it.get(k) is None or _vote([x.get(k) for x in g["items"]]) is None
                   or _vote([x.get(k) for x in g["items"]]) == it.get(k) for k in _SCALAR_KEYS):
                target = g
                break
        if target is None:
            target = {"name": name, "items": [], "last": gidx}
            groups.append(target)
        target["items"].append(it)
        target["last"] = gidx
    # Groups of one species that read the SAME CP are one Pokemon (a mid-swipe frame can open its own
    # group with the new header and the old card's body); pool them so the vote decides, not order.
    pooled, by_cp = [], {}
    for g in groups:
        cp = _vote([x.get("cp") for x in g["items"]])
        key = (g["name"], cp)
        if cp is not None and key in by_cp:
            print(f"[Dropped] merge_frames: {len(g['items'])} frame(s) of {g['name']} CP {cp} pooled into the group with the same CP")
            by_cp[key]["items"].extend(g["items"])
        else:
            pooled.append(g)
            if cp is not None:
                by_cp[key] = g
    groups = pooled
    out = []
    for g in groups:
        keys = []
        for x in g["items"]:
            for k in x:
                if k not in keys and k != "frame":
                    keys.append(k)
        rec = {}
        for k in keys:
            vals = [x.get(k) for x in g["items"]]
            if k in _FLAG_KEYS:
                rec[k] = True if any(v is True for v in vals) else (False if any(v is False for v in vals) else None)
            elif k in _MAX_LEVEL_KEYS:
                lv = [v for v in vals if isinstance(v, (int, float)) and not isinstance(v, bool)]
                rec[k] = max(lv) if lv else _vote(vals)
            elif k == "megaForms":
                rich = [v for v in vals if isinstance(v, list) and v]
                rec[k] = max(rich, key=lambda v: sum(1 for f in v for fv in f.values() if fv is not None)) if rich else (vals[0] if vals else [])
            else:
                rec[k] = _vote(vals)
        out.append(rec)
    return out


# ---------------------------------------------------------------------------
# Gemini vision OCR for video frames (server-side; the only text reader. The
# --video path only). Mirrors the exact prompt/JSON schema the phone app uses
# in Scout Dashboard.dc.html's runVideoPipeline(), so output drops straight
# into the app's existing "PASTE FROM ANY AI CHAT" -> mergeVideoImport() path
# with zero client-side changes. Dex resolution and IV/rank math are left to
# the client (mechanics.resolveDexByName / solveIVs / rankPctForLeague) —
# duplicating the 1500+ species BASE_STATS table here would be a maintenance
# trap. This script only extracts what's printed on screen.

# Google answers HTTP 404 for model generations it has retired; run_gemini_video_ocr() blacklists any model that 404s at runtime.

VIDEO_IMPORT_PROMPT = (
    "These are frames sampled from a Pokemon GO screen recording (collection list "
    "and/or Pokemon detail/appraise screens). Identify every distinct Pokemon shown. "
    "Merge repeat sightings of the same Pokemon across frames into one entry, using "
    "the most complete data seen. Respond with ONLY a JSON array, no markdown fences, "
    "no commentary. Each item: "
    '{"name": string, "gender":"M"|"F"|null, "cp": number|null, "cpCovered": true|false|null, '
    '"cpVisible": string|null, "hp": number|null, '
    '"candy": number|null, "xlCandy": number|null, "stardust": number|null, '
    '"powerUpDust": number|null, "powerUpCandy": number|null, "powerUpIsXl": true|false|null, '
    '"type": string|null, "weight": string|null, "height": string|null, '
    '"fastMove": string|null, "chargeMove1": string|null, "chargeMove2": string|null, '
    '"evolveCandy": number|null, "evolveButton": true|false|null, "atkIV": number|null, "defIV": number|null, '
    '"megaEnergy": number|null, "megaEnergyX": number|null, "megaEnergyY": number|null, '
    '"megaForms": [{"form":"X"|"Y"|null,"cost":number|null,"dotsFilled":number|null,'
    '"dotsTotal":number|null,"rest":string|null}], '
    '"staIV": number|null, "lucky": boolean, "shadow": boolean, "shiny": boolean, "shinyIcon": boolean, '
    '"costume": boolean, "background": boolean, '
    '"dynamax": true|null, "gigantamax": true|null, "maxMoveName": string|null, "maxAttackLevel": number|null, '
    '"maxGuardLevel": number|null, "maxSpiritLevel": number|null, "maxParticles": number|null, '
    '"favorite": boolean}. '
    "Type: the type names are printed as TEXT next to each type icon; read the words, not the icon artwork. "
    "Read EVERY type printed on the screen, as \"Type1 / Type2\" (for example \"Ice / Fairy\"); "
    "a Pokemon has one or two. Read it from the screen, never from the name: a regional form shares the "
    "name of the normal form but has different types (Alolan Ninetales is Ice / Fairy, Ninetales is Fire). "
    "evolveButton: true if an EVOLVE button is visible on the detail card, false if the card's button "
    "area is visible (POWER UP shown) but there is NO EVOLVE button (some event costumes cannot evolve), "
    "null if the buttons are not on screen or you cannot tell. Never guess. "
    "Max (Dynamax): a Pokemon that can Dynamax shows a row with a round magenta badge "
    "(crossed swords) and the word \"Dynamax\" between the height/weight strip and the "
    "stardust/candy counts; the same badge and word sit in the top bar once the card is "
    "scrolled. Set dynamax true ONLY if you can see that badge and word, else null. Set "
    "gigantamax true ONLY if the screen shows a Gigantamax form or names a G-Max move, "
    "else null. A \"Max Moves\" section shows three tiles: the Max Attack tile is named "
    "after its move (for example \"Max Darkness\", \"Max Flare\" or a \"G-Max ...\" move) "
    "and the other two are \"Max Guard\" and \"Max Spirit\". Each tile reads \"LEVEL n\" "
    "or \"LOCKED\": maxAttackLevel, maxGuardLevel and maxSpiritLevel are that n (null when "
    "LOCKED or not visible) and maxMoveName is the name on the Max Attack tile. maxParticles is "
    "the Max Particles balance if shown. Never guess these. "
    "Mega: a single \"<SPECIES> MEGA ENERGY\" count is megaEnergy; \"MEGA ENERGY X\" and "
    "\"MEGA ENERGY Y\" are megaEnergyX and megaEnergyY. One megaForms entry per MEGA "
    "EVOLVE button: form X or Y from the \"MEGA <SPECIES> X/Y\" label, cost = the number "
    "on the button, dotsFilled = filled round Mega Level dots under it, dotsTotal = all "
    "dots, rest = rest text such as \"4 DAYS\" on the Mega badge. Empty array if there "
    "is no MEGA EVOLVE button. "
    "CP COVERED: the big CP number at the top can be partly hidden behind the Pokemon (a tall Pokemon "
    "covers its own digits). When ANY digit of it is hidden or unclear, set cp to null, cpCovered to true, "
    "and cpVisible to the digits you CAN see in order with a ? for every hidden digit (e.g. \"2??6\" for a "
    "four-digit CP whose middle two digits are hidden). Never guess a hidden digit. When every digit is "
    "clearly visible set cpCovered false and cpVisible null. powerUpIsXl: true when the second cost on the "
    "POWER UP button is Candy XL (the striped candy icon), false when it is plain Candy, null if unsure. "
    "CP is the badge at the TOP of a detail card \u2014 never the stardust figure (the "
    "large comma-grouped number). If a card is scrolled past its top and no CP badge "
    "is visible in any frame, use null. A shadow Pokemon shows a PURIFY button and the "
    "Frustration move. A shiny Pokemon has a visibly different color palette from its normal coloring (e.g. a gold Magikarp "
    "instead of red-orange) \u2014 set shiny true only when you can see that distinct coloring or the small sparkles icon on the "
    "card, never guess from name or CP alone. Set shinyIcon true ONLY if you can actually see that sparkles icon. costume: true only "
    "if the Pokemon visibly wears a hat, outfit or accessory it does not wear by default. background: true only if the detail card "
    "shows a special illustrated backdrop (event or location art) instead of the plain default sky or gradient. Answer false when "
    "unsure. Moves come from the Gyms & Raids section: the first is "
    "fastMove, the rest are charge moves; names only, without the type in parentheses. "
    "VISIBLE-ONLY RULE: weight, height, gender, type, moves, candy and stardust are copied ONLY from "
    "text or symbols actually visible in a frame of that Pokemon. If a frame is scrolled so the "
    "Gyms & Raids moves, the weight/height strip or the gender symbol are not on screen, leave those "
    "fields null: never fill them from what that species usually knows or has, and never take a "
    "value from a different Pokemon's frame. "
    "REPORTING RULE (read first): report EVERY Pokemon whose name you can read, even "
    "if every other field is null. A partially-readable Pokemon is still a Pokemon "
    "\u2014 emit it with nulls. The null/never-guess rules below apply to individual "
    "FIELDS, never to whether a Pokemon is listed. Only return an empty array if "
    "these frames genuinely contain no Pokemon at all (map view, item bag, loading "
    "screen).\n"
    "IV RULES (important):\n"
    "- Frames fall into two kinds. A DETAIL screen shows CP at the top, HP, "
    "weight/height, candy and the POWER UP / EVOLVE buttons. An APPRAISAL screen "
    "shows three labelled stat bars (Attack, Defense, HP) and a star rating.\n"
    "- atkIV/defIV/staIV exist ONLY as printed 0-15 numbers next to those bars, which "
    "appear once the appraisal is expanded. If you can see bars or stars but no "
    "numbers, return null for all three.\n"
    "- NEVER convert bar length, bar colour, star count or the appraisal phrase into "
    "an IV number. A full red bar is not 15.\n"
    "- powerUpDust is the SMALL stardust number printed directly on/beside the POWER "
    "UP button on a detail screen (next to a small candy count) \u2014 completely "
    "different from the large comma-grouped account-wide stardust balance elsewhere "
    "on screen. If the Power Up button is greyed out, missing, or shows only an XL "
    "Candy icon with no stardust number, return null; never guess it from the balance "
    "figure or from candy count alone.\n"
    "- The same Pokemon often appears on both screen kinds across frames: take "
    "CP/HP/candy/powerUpDust from the detail frames and the IV numbers from the "
    "appraisal frames, and merge them into one entry.\n"
    "- Use null for any FIELD not clearly visible. Never guess a field value \u2014 "
    "but never drop the Pokemon itself over a missing field."
)

# Appraisal recordings only — reads the star tier and which stat bars are
# completely full (never a 0-15 IV number off a partial bar), matching the
# phone app's appraisalPrompt(). The client's mergeAppraisalImport() turns
# star tier + full bars + CP/HP into the exact spread.
_FRAME_HEAD = (
    "These are consecutive frames, in order, sampled from a Pokemon GO screen recording. They are "
    "numbered 1, 2, 3 ... in the order given. Read EACH frame entirely on its own: never combine or "
    "carry values from one frame to another, never take a value from a different Pokemon's frame, and "
    "never fill a value from what that species usually has. Respond with ONLY a JSON array, no "
    "markdown fences, no commentary: one object per frame that shows a Pokemon (leave out frames that "
    "show none), in frame order. Each object has \"frame\" (the frame number) and then only the fields "
    "below that are VISIBLE in that frame; leave out every field you cannot see (a left-out field counts "
    "as null). Fields: "
)
_rest = VIDEO_IMPORT_PROMPT.split(" Each item: ", 1)[1]
VIDEO_FRAME_PROMPT = _FRAME_HEAD + _rest.replace('{"name": string,', '{"frame": number, "name": string,', 1).replace("in any frame", "in that frame")

APPRAISAL_PROMPT = (
    "These are frames from a Pokemon GO APPRAISAL screen recording. Each Pokemon is "
    "shown on its appraisal view: a team-leader badge with a star rating, and three "
    "labelled stat bars (Attack, Defense, HP). Identify every distinct Pokemon. Merge "
    "repeat frames of the same Pokemon into one entry using the most complete data. "
    "Respond with ONLY a JSON array, no markdown, no commentary. Each item: "
    '{"name": string, "cp": number|null, "hp": number|null, "stars": 0|1|2|3|null, '
    '"perfect": boolean, "maxed": string[]}. \n'
    "RULES:\n"
    "- name is the Pokemon name at the top of the card; cp is the CP badge; hp is the "
    '"X / X HP" number (either figure).\n'
    "- stars = how many stars are filled in the appraisal badge medallion (0, 1, 2, or "
    "3). Use null only if the badge is not visible in any frame.\n"
    "- perfect = true ONLY when the rating is a flawless 100% (the badge/bars are shown "
    "fully red, or all three bars are completely full). Otherwise false.\n"
    "- maxed = the subset of [\"atk\",\"def\",\"sta\"] whose bar is COMPLETELY full "
    "— the coloured fill reaches the far right end of the bar. A bar that is nearly "
    "full but has any grey gap at the right is NOT maxed. Use \"atk\" for the Attack "
    "bar, \"def\" for Defense, \"sta\" for the HP bar. Return [] if no bar is "
    "completely full.\n"
    "- Do NOT output any 0-15 IV numbers. Report only the star tier and which bars are "
    "full.\n"
    "- Report every Pokemon whose name you can read, even if other fields are null."
)

# One 1080px phone frame is ~140-180K base64 chars, so the char budget is sized for MAX_FRAMES_PER_BATCH frames
# (fewer, bigger requests spend less of the free tier's per-model daily request cap).
MAX_FRAMES_PER_BATCH = 10
BATCH_CHAR_BUDGET = 1600000
REQUEST_TIMEOUT_S = 180
DEBUG_DIR = os.environ.get("POGO_DEBUG_DIR", "data/debug")  # diagnostics from the video import; tests point this at a temp dir
BULK_BUDGET_S = 1800   # the main pass may take this long to ride out a Google-side overload
VERIFY_BUDGET_S = 360  # wall-clock cap for the optional second-opinion pass
BATCH_PACE_S = 1.5


# ---------------------------------------------------------------------------
# Exact IV measurement from the appraisal bars.
#
# The appraisal bar is three segments worth 5 IV each (15 total) and the fill is
# strictly proportional, so IV = round(15 * filledWidth / totalWidth). One IV
# point is ~1/5 of a segment; on a 417px bar that is ~28px, far above pixel
# noise. This is MEASUREMENT, not inference — no model is asked to judge how
# full a bar looks, which is the one thing vision models reliably get wrong.
#
# Verified against two known screenshots: Ho-Oh read 15.000/15.000/12.029 and
# Absol 14.033/15.000/15.000 — every raw value within 0.033 of an integer, and
# both spreads reproduce the on-screen CP and HP exactly through the game's own
# CP/HP formulas.
BAR_MIN_WIDTH_FRAC = 0.25   # a real bar spans >25% of screen width
BAR_SEARCH_TOP_FRAC = 0.55  # appraisal card sits in the lower part of the screen
BAR_SEARCH_RIGHT_FRAC = 0.62
BAR_GAP_TOLERANCE = 25      # px of non-bar allowed inside a bar (segment gaps)


def _bar_px_kind(r, g, b):
    """'fill' (saturated red/orange), 'track' (pale grey remainder) or None."""
    mx, mn = max(r, g, b), min(r, g, b)
    if mx > 120 and (mx - mn) > 45 and r > b:
        return "fill"
    if 200 < mx < 243 and (mx - mn) < 12:
        return "track"
    return None


def measure_appraisal_bars(image_path):
    """Read Attack/Defense/HP IVs off an appraisal screenshot by measuring bar
    fill. Returns {'atk','def','sta','raw','rawSegment','maxDrift','rowSpread',
    'confidence','candidates'} or None when the frame does not show three
    appraisal bars.

    Three independent measurements are fused:
      1. whole-bar fill fraction  — 15 * filled/total
      2. per-segment fill         — which of the 3 segments the fill ends in,
                                     plus the fraction within that segment
      3. multi-row agreement      — both of the above on up to 5 rows, median
    Where they agree the IV is certain. Where they do not, the frame still
    reports its best value but carries ranked alternates, and the CP/HP gate
    downstream picks the one that actually reproduces the on-screen numbers."""
    try:
        img = Image.open(image_path).convert("RGB")
    except Exception:
        return None
    W, H = img.size
    if W < 200 or H < 200:
        return None
    px = img.load()
    x_lo, x_hi = int(W * 0.06), int(W * BAR_SEARCH_RIGHT_FRAC)
    y_lo = int(H * BAR_SEARCH_TOP_FRAC)

    # 1. Rows carrying enough bar-coloured pixels to be part of a bar.
    hit_rows = []
    step = max(1, W // 400)
    need = (x_hi - x_lo) * 0.35 / step
    for y in range(y_lo, H):
        n = 0
        for x in range(x_lo, x_hi, step):
            if _bar_px_kind(*px[x, y]):
                n += 1
        if n > need:
            hit_rows.append(y)
    if not hit_rows:
        return None

    # 2. Group contiguous rows into bands; a bar is several rows thick.
    bands, cur = [], [hit_rows[0]]
    for y in hit_rows[1:]:
        if y - cur[-1] <= 2:
            cur.append(y)
        else:
            bands.append(cur)
            cur = [y]
    bands.append(cur)
    bands = [b for b in bands if len(b) >= max(6, H // 300)]

    # 3. Measure each band with BOTH independent methods on SEVERAL rows.
    measured = []
    for band in bands:
        rows = _band_sample_rows(band)
        whole, seg = [], []
        extent = None
        for my in rows:
            ext = _scan_row(px, my, x_lo, x_hi)
            if not ext:
                continue
            x0, x1, last_fill, runs = ext
            width = x1 - x0 + 1
            if width < W * BAR_MIN_WIDTH_FRAC:
                continue
            extent = (x0, x1)
            whole.append(15.0 * (last_fill - x0 + 1) / width)
            s = _segment_value(runs, x0, x1)
            if s is not None:
                seg.append(s)
        if extent is None or not whole:
            continue
        measured.append(_reconcile(_median(whole), _median(seg) if seg else None,
                                   _spread(whole)))

    # 4. The appraisal trio is the last three consistent bars on screen.
    if len(measured) < 3:
        return None
    trio = measured[-3:]
    if any(m["iv"] is None for m in trio):
        return None
    ivs = [m["iv"] for m in trio]
    if any(v < 0 or v > 15 for v in ivs):
        return None
    drift = max(m["drift"] for m in trio)
    # A clean read lands within ~0.2 of an integer. Anything vaguer means the
    # bars were occluded or mid-animation. We no longer discard outright: we
    # emit alternates so the CP/HP gate downstream can arbitrate.
    conf = "high"
    if drift > 0.25 or any(m["disagree"] for m in trio):
        conf = "low"
    if drift > 0.45:
        return None
    return {
        "atk": ivs[0], "def": ivs[1], "sta": ivs[2],
        "raw": [round(m["whole"], 3) for m in trio],
        "rawSegment": [None if m["seg"] is None else round(m["seg"], 3) for m in trio],
        "maxDrift": round(drift, 3),
        "rowSpread": round(max(m["rowSpread"] for m in trio), 3),
        "confidence": conf,
        # Ordered per-stat alternates (best first) for CP/HP arbitration.
        "candidates": [m["candidates"] for m in trio],
    }


def _median(vals):
    v = sorted(vals)
    n = len(v)
    return v[n // 2] if n % 2 else 0.5 * (v[n // 2 - 1] + v[n // 2])


def _spread(vals):
    return max(vals) - min(vals) if vals else 0.0


def _band_sample_rows(band):
    """Up to 5 rows from the band's middle 60% — edges are antialiased."""
    n = len(band)
    lo, hi = int(n * 0.2), max(int(n * 0.8), int(n * 0.2) + 1)
    inner = band[lo:hi] or band
    if len(inner) <= 5:
        return inner
    stepq = (len(inner) - 1) / 4.0
    return [inner[int(round(i * stepq))] for i in range(5)]


def _scan_row(px, my, x_lo, x_hi):
    """Walk one row; return (x0, x1, last_fill_x, runs) where runs is the list of
    (kind, start, end) spans making up the bar."""
    x0 = None
    for x in range(x_lo, x_hi):
        if _bar_px_kind(*px[x, my]):
            x0 = x
            break
    if x0 is None:
        return None
    x1 = last_fill = x0
    gap = 0
    runs = []
    cur_kind, cur_start = None, x0
    for x in range(x0, x_hi):
        kind = _bar_px_kind(*px[x, my])
        if kind:
            x1, gap = x, 0
            if kind == "fill":
                last_fill = x
            if kind != cur_kind:
                if cur_kind:
                    runs.append((cur_kind, cur_start, x - 1))
                cur_kind, cur_start = kind, x
        else:
            gap += 1
            if gap > BAR_GAP_TOLERANCE:
                break
    if cur_kind:
        runs.append((cur_kind, cur_start, x1))
    return x0, x1, last_fill, runs


def _segment_value(runs, x0, x1):
    """Independent read: locate the segment the fill ends in and measure the
    fraction WITHIN that segment, referenced to the segment's own boundaries
    rather than the whole bar. Immune to rounded end caps and to error in the
    bar's overall width. Returns an IV in 0..15 or None."""
    width = x1 - x0 + 1
    if width <= 0:
        return None
    seg_w = width / 3.0
    fill_end = None
    for kind, a, b in runs:
        if kind == "fill":
            fill_end = b
    if fill_end is None:
        return 0.0
    rel = fill_end - x0 + 1
    idx = min(2, int(rel / seg_w))          # which of the 3 segments
    within = (rel - idx * seg_w) / seg_w    # 0..1 inside that segment
    return 5.0 * idx + 5.0 * within


# How far the two methods may disagree before we stop trusting either outright.
METHOD_AGREE_TOL = 0.5


def _reconcile(whole, seg, row_spread):
    """Fuse the whole-bar and per-segment reads into one IV plus ranked
    alternates. When the methods agree we are done; when they do not, both
    roundings go forward as candidates for the CP/HP gate to settle."""
    vals = [whole] if seg is None else [whole, seg]
    best = _median(vals) if len(vals) > 1 else whole
    iv = int(round(best))
    if iv < 0 or iv > 15:
        return {"iv": None, "whole": whole, "seg": seg, "drift": 1.0,
                "rowSpread": row_spread, "disagree": True, "candidates": []}
    disagree = seg is not None and abs(whole - seg) > METHOD_AGREE_TOL
    drift = abs(best - iv)
    cands = [iv]
    for alt in (int(round(whole)), int(round(seg)) if seg is not None else None,
                iv + (1 if best > iv else -1)):
        if alt is not None and 0 <= alt <= 15 and alt not in cands:
            cands.append(alt)
    # A confident read offers no alternates at all; a shaky one offers the
    # neighbours in order of how close the measurement sat to them.
    if not disagree and drift < 0.2 and row_spread < 0.2:
        cands = [iv]
    return {"iv": iv, "whole": whole, "seg": seg, "drift": drift,
            "rowSpread": row_spread, "disagree": disagree, "candidates": cands}


# Identification-only prompt for the measured-bar pipeline. The IVs come from
# measure_appraisal_bars(), so the model is never asked about bars or stars at
# all — only the three printed values it reads reliably.
APPRAISAL_ID_PROMPT = (
    "This is one frame from a Pokemon GO appraisal screen. Respond with ONLY a "
    "JSON array containing exactly ONE object, no markdown, no commentary: "
    '[{"name": str, "cp": int|null, "hp": int|null}]\n'
    "- name is the Pokemon's species name shown on the card. If it has been given "
    "a nickname you cannot resolve to a species, use null.\n"
    "- cp is the number after CP at the top of the screen.\n"
    '- hp is the number in the "X / X HP" line (either figure \u2014 they match).\n'
    "- Do NOT report IVs, stars, bars or percentages. Ignore them entirely.\n"
    "- Use null for anything not clearly legible. Never guess."
)


APPRAISAL_ID_BATCH_PROMPT = (
    "These are {n} separate frames from a Pokemon GO appraisal screen, in order. "
    "Respond with ONLY a JSON array of exactly {n} objects, one per image, in the "
    "SAME ORDER as the images, no markdown, no commentary: "
    '[{{"i": int, "name": str|null, "cp": int|null, "hp": int|null}}]\n'
    "- i is the 0-based index of the image this object describes. Always include it.\n"
    "- Return one object for EVERY image, even if unreadable (use nulls). Never "
    "merge two images into one object and never skip one.\n"
    "- name is the Pokemon's species name shown on the card. If it has been given "
    "a nickname you cannot resolve to a species, use null.\n"
    "- cp is the number after CP at the top of the screen.\n"
    '- hp is the number in the "X / X HP" line (either figure - they match).\n'
    "- Do NOT report IVs, stars, bars or percentages. Ignore them entirely.\n"
    "- Use null for anything not clearly legible. Never guess."
)

APPRAISAL_ID_BATCH_SIZE = 8

# The crop send: each sighting goes up as ONE small image, the CP strip stacked over the name/HP strip (cut from the frame by _id_crop_image),
# so a sighting costs a few KB instead of the ~140-180K base64 chars of a full frame. The output schema is the same as the full-frame prompts.
_ID_CROP_WHAT = (
    "Each image is NOT a whole screen: it is two crops of one Pokemon GO appraisal screen stacked top to bottom with a grey gap between them. "
    "The TOP crop shows the CP line (\"CP\" and a number). The BOTTOM crop shows the Pokemon's name and, just under it, the \"X / X HP\" line.\n"
)
APPRAISAL_ID_CROP_BATCH_PROMPT = (
    "These are {n} separate sightings from a Pokemon GO appraisal screen, in order. " + _ID_CROP_WHAT +
    "Respond with ONLY a JSON array of exactly {n} objects, one per image, in the "
    "SAME ORDER as the images, no markdown, no commentary: "
    '[{{"i": int, "name": str|null, "cp": int|null, "hp": int|null}}]\n'
    "- i is the 0-based index of the image this object describes. Always include it.\n"
    "- Return one object for EVERY image, even if unreadable (use nulls). Never "
    "merge two images into one object and never skip one.\n"
    "- name is the Pokemon's species name in the bottom crop. If it has been given "
    "a nickname you cannot resolve to a species, use null.\n"
    "- cp is the number after CP in the top crop.\n"
    '- hp is the number in the "X / X HP" line of the bottom crop (either figure - they match).\n'
    "- Do NOT report IVs, stars, bars or percentages. Ignore them entirely.\n"
    "- Use null for anything not clearly legible (a crop that is cut off or blank: null). Never guess."
)
APPRAISAL_ID_CROP_PROMPT = (
    "This is one sighting from a Pokemon GO appraisal screen. " + _ID_CROP_WHAT +
    "Respond with ONLY a JSON array containing exactly ONE object, no markdown, no commentary: "
    '[{"name": str, "cp": int|null, "hp": int|null}]\n'
    "- name is the Pokemon's species name in the bottom crop. If it has been given "
    "a nickname you cannot resolve to a species, use null.\n"
    "- cp is the number after CP in the top crop.\n"
    '- hp is the number in the "X / X HP" line of the bottom crop (either figure - they match).\n'
    "- Do NOT report IVs, stars, bars or percentages. Ignore them entirely.\n"
    "- Use null for anything not clearly legible (a crop that is cut off or blank: null). Never guess."
)
APPRAISAL_CROP_PAD = 0.012     # fraction of the frame added on every side of each strip, so a digit on the strip's edge is not cut
APPRAISAL_CROP_CP_STRIP = (0.33, 0.05, 0.61, 0.10)   # the CP line as SENT: wider than the stillness strip, a 4-digit CP ("CP1463") spans 0.34..0.59 of the width at rest
APPRAISAL_CROP_NAMEHP_STRIP = (0.315, 0.395, 0.685, 0.485)   # name + HP as SENT: centred on the card, wide enough for a long name ("Squawkabilly")
APPRAISAL_CROP_SHIFT_MIN = 0.01   # a card pushed sideways by less than this fraction of the width is cropped where it rests
APPRAISAL_CROP_MIN_PX = 12     # a strip narrower or shorter than this (a tiny test frame, a failed decode) means: send the full frame
APPRAISAL_CROP_GAP_PX = 8      # grey gap between the two stacked crops


def _row_dark_runs(px, y, W, min_run):
    """Split one row into runs of "darker than this row's midpoint".

    The threshold is derived per row from that row's own min/max luminance, so
    it holds whatever the bar's actual colour is — red on white, green on cream,
    or a re-encoded video frame whose colours have drifted. Nothing here refers
    to a specific hue.
    """
    xlo, xhi = int(W * 0.02), int(W * 0.98)
    lo, hi = 255.0, 0.0
    for x in range(xlo, xhi):
        r, g, b = px[x, y]
        l = 0.299 * r + 0.587 * g + 0.114 * b
        if l < lo:
            lo = l
        if l > hi:
            hi = l
    if hi - lo < 45:
        return []
    t = (lo + hi) / 2.0
    runs, start = [], None
    for x in range(xlo, xhi):
        r, g, b = px[x, y]
        dark = (0.299 * r + 0.587 * g + 0.114 * b) < t
        if dark and start is None:
            start = x
        elif not dark and start is not None:
            runs.append((start, x - 1))
            start = None
    if start is not None:
        runs.append((start, xhi - 1))
    return [r for r in runs if r[1] - r[0] + 1 >= min_run]


def _bar_groups(runs, W):
    """Cluster a row's runs into bar-shaped groups: exactly three runs of equal
    width separated by narrow gaps. That shape is what an appraisal bar IS —
    three segments, the last possibly cut short by the fill.

    Three is required, not 2-3. A two-run group is ambiguous: it can be a bar
    whose fill stops in segment 2, or a bar whose first gap was blurred away by
    video encoding so that segments 1+2 arrived as ONE run. The two cases are
    indistinguishable from the group alone, and reading the second as the first
    makes seg_w twice the truth — which inflates the reconstructed bar width the
    same way and reads a true 15 as a 6. With three runs the two leading
    segments are both known-complete and can be checked against each other, so
    a merged run is caught by the equal-width test instead of silently setting
    the scale."""
    if not runs:
        return []
    groups, cur = [], [runs[0]]
    for i in range(1, len(runs)):
        gap = runs[i][0] - runs[i - 1][1] - 1
        w = runs[i - 1][1] - runs[i - 1][0] + 1
        if gap <= max(6, w * 0.35):
            cur.append(runs[i])
        else:
            groups.append(cur)
            cur = [runs[i]]
    groups.append(cur)
    out = []
    for gr in groups:
        if not (1 <= len(gr) <= 3):
            continue
        widths = [r[1] - r[0] + 1 for r in gr]
        span = gr[-1][1] - gr[0][0] + 1
        if span < W * 0.03 or span > W * 0.80:
            continue
        g = {"x0": gr[0][0], "fill_end": gr[-1][1], "span": span,
             "nruns": len(gr), "seg_w": None, "gap": None}
        if len(gr) == 3:
            complete = widths[:-1]      # the last segment may be partly filled
            lo, hi = min(complete), max(complete)
            if hi - lo > max(3, hi * 0.15):
                continue                # a merged run — not a real 3-segment bar
            if widths[-1] > hi * 1.15:
                continue
            g["seg_w"] = (lo + hi) // 2
            g["gap"] = gr[1][0] - gr[0][1] - 1
        out.append(g)
    return out


def _median_int(vals):
    """Lower-middle value — keeps pixel measurements as whole pixels."""
    s = sorted(vals)
    return s[len(s) // 2]


def measure_appraisal_bars_structural(image_path):
    """Colour-free fallback reader.

    Finds the bars by SHAPE rather than hue: three parallel rows, each made of
    equal-width segments with narrow gaps, sharing a left edge and evenly
    spaced. The full bar width is reconstructed from the segment geometry
    (3 segments + 2 gaps), so a bar that is only part-filled still yields a
    correct denominator without needing to see its unfilled remainder.

    This exists because the colour thresholds in _bar_px_kind were calibrated on
    PNG screenshots and find nothing at all on frames that have been through
    video encoding and rescaling — a recording measured 0/20 frames while the
    same screen as a screenshot measured perfectly.
    """
    try:
        img = Image.open(image_path).convert("RGB")
    except Exception:
        return None
    W, H = img.size
    if W < 200 or H < 200:
        return None
    px = img.load()
    min_run = max(6, int(W * 0.02))

    cand = []
    for y in range(int(H * 0.35), H):
        runs = _row_dark_runs(px, y, W, min_run)
        if len(runs) < 2:
            continue
        for g in _bar_groups(runs, W):
            g["y"] = y
            cand.append(g)
    if not cand:
        return None

    bands, cur = [], []
    for r in cand:
        if cur and r["y"] - cur[-1]["y"] <= 2 and abs(r["x0"] - cur[0]["x0"]) <= max(3, W * 0.01):
            cur.append(r)
        else:
            if len(cur) >= 3:
                bands.append(cur)
            cur = [r]
    if len(cur) >= 3:
        bands.append(cur)
    if len(bands) < 3:
        return None

    def mid(b):
        return b[len(b) // 2]

    best = None
    for i in range(len(bands)):
        for j in range(i + 1, len(bands)):
            for k in range(j + 1, len(bands)):
                t = [mid(bands[i]), mid(bands[j]), mid(bands[k])]
                xs = [r["x0"] for r in t]
                if max(xs) - min(xs) > max(3, W * 0.01):
                    continue
                g1 = t[1]["y"] - t[0]["y"]
                g2 = t[2]["y"] - t[1]["y"]
                if abs(g1 - g2) > max(5, H * 0.01):
                    continue
                sw = [r["seg_w"] for r in t if r["seg_w"]]
                if sw and max(sw) - min(sw) > max(3, max(sw) * 0.15):
                    continue
                # Prefer the lowest trio on screen: the appraisal card sits
                # below everything else it could be confused with.
                if best is None or t[0]["y"] > best[0][0]["y"]:
                    best = (t, [bands[i], bands[j], bands[k]])
    if best is None:
        return None

    trio = best[1]
    allrows = [r for b in trio for r in b]
    # The SCALE (segment width + gap) may only be taken from rows that actually
    # showed all three segments. A row whose fill stops early shows fewer runs
    # and says nothing about how wide a segment is; letting it set the scale is
    # what read a full bar as a third of one. Bars share one geometry, so the
    # scale measured on the fullest bar applies to all three.
    scaled = [r for r in allrows if r["seg_w"]]
    if not scaled:
        print("[Bars] structural: no row showed three complete segments — "
              "cannot establish bar width, skipping frame")
        return None
    seg_w = _median_int([r["seg_w"] for r in scaled])
    gap = _median_int([r["gap"] for r in scaled])
    x0 = _median_int([r["x0"] for r in allrows])
    width = 3 * seg_w + 2 * gap
    if width <= 0:
        return None
    # A fill can never run past the end of its own bar. If some band's fill
    # extends beyond the reconstructed width, the width is wrong (merged
    # segments), and every IV derived from it is wrong by the same factor.
    widest = max(r["fill_end"] for r in allrows) - x0 + 1
    if widest > width * 1.04:
        print(f"[Bars] structural: reconstructed width {width}px is smaller than "
              f"the observed fill {widest}px — segment geometry is wrong, "
              f"skipping frame")
        return None

    raw = []
    for b in trio:
        vals = sorted(15.0 * (r["fill_end"] - x0 + 1) / width for r in b)
        raw.append(vals[len(vals) // 2])
    ivs = [int(round(v)) for v in raw]
    if any(v < 0 or v > 15 for v in ivs):
        return None
    drift = max(abs(v - round(v)) for v in raw)
    if drift > 0.45:
        return None
    cands = []
    for v, iv in zip(raw, ivs):
        alt = [iv]
        nb = iv + (1 if v > iv else -1)
        if abs(v - iv) > 0.2 and 0 <= nb <= 15:
            alt.append(nb)
        cands.append(alt)
    return {"atk": ivs[0], "def": ivs[1], "sta": ivs[2],
            "raw": [round(v, 3) for v in raw],
            "rawSegment": [None, None, None],
            "maxDrift": round(drift, 3), "rowSpread": 0.0,
            "confidence": "high" if drift < 0.2 else "low",
            "candidates": cands, "method": "structural",
            "bands": {"x0": x0, "segW": seg_w, "gap": gap, "width": width,
                      "fillEnds": [max(r["fill_end"] for r in b) for b in trio]}}


def _frame_white_point(img):
    """Luminance of the frame's brightest 0.1% — its effective white.

    Every threshold below is a RATIO of this rather than an absolute value.
    The original thresholds were ratios of 255 with the 255 baked in, which is
    correct only for a frame that actually reaches full scale. An HDR screen
    recording decoded without tone-mapping peaks around 137, and the same UI
    then sits at roughly half the code values the constants assume \u2014 the gold
    bar fill lands on (120,107,78), missing `mx > 120` and `chroma > 45` by one
    and three counts respectively. Scaling by the measured white point makes
    one set of thresholds fit both a clean screenshot and a crushed frame.
    """
    h = img.convert("L").histogram()
    total = sum(h) or 1
    acc = 0
    for v in range(255, -1, -1):
        acc += h[v]
        if acc >= total * 0.001:
            return max(v, 32)
    return 255


def _warm_runs(px, y, x_lo, x_hi, min_chroma, min_run):
    """Horizontal runs of bar-fill colour in one row.

    The test is WARMTH rather than darkness. Red is measured against the LOWER
    of green and blue: an earlier version required r >= g >= b, true of the gold
    fill in a video frame (120,107,78) but false of the red Attack bar
    (232,171,178) where blue sits above green, so red and pink bars were
    rejected outright and a screenshot of them found nothing at all. The appraisal fill is a
    gold/red on a near-white card, so it is barely darker than its background
    but strongly warmer \u2014 42 counts of red-blue separation on a frame whose
    total luminance range is 8. Thresholding on luminance finds the dark
    team-leader avatar sharing the row and misses the bar entirely.
    """
    runs, start = [], None
    for x in range(x_lo, x_hi):
        r, g, b = px[x, y]
        warm = (r - min(g, b)) >= min_chroma and r > g
        if warm and start is None:
            start = x
        elif not warm and start is not None:
            if x - start >= min_run:
                runs.append((start, x - 1))
            start = None
    if start is not None and x_hi - start >= min_run:
        runs.append((start, x_hi - 1))
    return runs


def _one_bar(runs, max_gap):
    """Trim a row's runs to the ones belonging to a single bar.

    Walk left to right and stop at the first jump wider than a segment gap.
    Otherwise the row's last run can be something else warm further right - the
    trainer avatar's face sits level with the Attack bar - and the bar measures
    as far as that, overshoots its own reconstructed width, and is discarded.
    """
    out = [runs[0]]
    for r in runs[1:]:
        if r[0] - out[-1][1] - 1 > max_gap:
            break
        out.append(r)
    return out


def measure_appraisal_bars_warm(image_path, relaxed=False):
    """Primary reader: find the three appraisal bars by fill warmth, then take
    the bar width from the SEGMENT GEOMETRY rather than from any single bar's
    extent.

    Three segments and two gaps reconstruct the full width even when no bar is
    full, and the widest observed fill is used as a floor (a fill can never
    exceed its own bar). Verified against three frames of the reference
    recording: 14/15/15, 13/11/6 and 10/9/9, every raw value within 0.17 of an
    integer.

    relaxed=True is the retry for a frame the normal reading found nothing on (a long run of such frames is a whole Pokemon lost): a lower
    warmth threshold, bands of 5 rows instead of 8 and a drift up to 0.5. Whatever it reads is 'low' confidence and method 'warm-relaxed'."""
    try:
        img = Image.open(image_path).convert("RGB")
    except Exception:
        return None
    W, H = img.size
    if W < 200 or H < 200:
        return None
    px = img.load()
    white = _frame_white_point(img)
    min_chroma = max(8, int(round((0.10 if relaxed else 0.14) * white)))
    min_rows = 5 if relaxed else 8
    max_drift = 0.5 if relaxed else 0.35
    min_run = max(4, int(round(W * 0.01)))
    x_lo, x_hi = int(W * 0.02), int(W * 0.98)

    # NO span filter here. A bar showing 2/15 is only ~55px of fill on a 420px
    # bar, and requiring a span of 8% of frame width threw every low-IV bar
    # away — after which the trio search had nothing left but the Pokemon
    # sprite and the animating UI to the right of the card, matched those as
    # "bars", and reported confident nonsense. It is why high-IV Pokemon read
    # correctly for weeks while low ones came out as garbage.
    rows = []
    max_gap = int(round(W * 0.02))
    for y in range(int(H * 0.30), H):
        runs = _warm_runs(px, y, x_lo, x_hi, min_chroma, min_run)
        if runs:
            rows.append((y, _one_bar(runs, max_gap)))
    if not rows:
        return None

    bands, cur = [], []
    for row in rows:
        if (cur and row[0] - cur[-1][0] <= 2
                and abs(row[1][0][0] - cur[0][1][0][0]) <= 4):
            cur.append(row)
        else:
            if len(cur) >= min_rows:
                bands.append(cur)
            cur = [row]
    if len(cur) >= min_rows:
        bands.append(cur)
    if len(bands) < 3:
        return None

    info = []
    for b in bands:
        m = b[len(b) // 2][1]
        info.append({"top": b[0][0], "bot": b[-1][0],
                     "mid": (b[0][0] + b[-1][0]) / 2.0,
                     "x0": m[0][0], "fe": m[-1][1], "runs": m})

    # Bars of one card share a left edge, so cluster bands by x0 first and
    # only then look for structure. Searching all band triples for "three that
    # happen to line up" is what let unrelated screen furniture win.
    used = [False] * len(info)
    clusters = []
    for i in range(len(info)):
        if used[i]:
            continue
        cl = [info[i]]
        used[i] = True
        for j in range(i + 1, len(info)):
            if not used[j] and abs(info[j]["x0"] - info[i]["x0"]) <= 5:
                cl.append(info[j])
                used[j] = True
        clusters.append(cl)

    best = None
    for cl in clusters:
        if len(cl) < 3:
            continue
        segs, gaps = [], []
        for b in cl:
            rs = b["runs"]
            for i in range(len(rs) - 1):
                w = rs[i][1] - rs[i][0] + 1
                g = rs[i + 1][0] - rs[i][1] - 1
                if 2 <= g <= max_gap and W * 0.06 < w < W * 0.20:
                    segs.append(w)
                    gaps.append(g)
        if not segs:
            continue
        seg_w = _median_int(segs)
        gap = _median_int(gaps)
        width = 3 * seg_w + 2 * gap
        x0 = _median_int([b["x0"] for b in cl])
        # Width comes from segment geometry ALONE. The previous version also
        # took max(observed fill) as a floor, so whenever the longest bar in
        # view was not actually full it silently became the 15/15 reference —
        # pegging that stat to exactly 15.000 and inflating the other two.
        ok = sorted((b for b in cl if (b["fe"] - x0 + 1) <= width * 1.04),
                    key=lambda b: b["mid"])
        for i in range(len(ok) - 2):
            t = ok[i:i + 3]
            p1 = t[1]["mid"] - t[0]["mid"]
            p2 = t[2]["mid"] - t[1]["mid"]
            if abs(p1 - p2) > max(6, 0.12 * max(p1, p2)):
                continue
            if not (H * 0.02 <= p1 <= H * 0.10):
                continue
            if best is None or t[0]["mid"] > best["t"][0]["mid"]:
                best = {"t": t, "seg_w": seg_w, "gap": gap,
                        "width": width, "x0": x0}
    if best is None:
        return None

    x0, width = best["x0"], best["width"]
    raw = [15.0 * (b["fe"] - x0 + 1) / width for b in best["t"]]
    ivs = [int(round(v)) for v in raw]
    if any(v < 0 or v > 15 for v in ivs):
        return None
    drift = max(abs(v - round(v)) for v in raw)
    # A correctly located bar lands within about 0.2 of an integer; the three
    # verified reference frames sit at 0.077-0.096. Anything past 0.35 is a
    # frame caught mid-animation or a misplaced reference, not a close call.
    if drift > max_drift:
        return None
    cands = []
    for v, iv in zip(raw, ivs):
        alt = [iv]
        nb = iv + (1 if v > iv else -1)
        if abs(v - iv) > 0.2 and 0 <= nb <= 15:
            alt.append(nb)
        cands.append(alt)
    return {"atk": ivs[0], "def": ivs[1], "sta": ivs[2],
            "raw": [round(v, 3) for v in raw],
            "rawSegment": [None, None, None],
            "maxDrift": round(drift, 3), "rowSpread": 0.0,
            "confidence": "high" if drift < 0.2 and not relaxed else "low",
            "candidates": cands, "method": "warm-relaxed" if relaxed else "warm",
            "bands": {"x0": x0, "segW": best["seg_w"], "gap": best["gap"],
                      "width": width, "white": white,
                      "barYs": [b["top"] for b in best["t"]],
                      "barMids": [b["mid"] for b in best["t"]],
                      "size": [W, H],
                      "fillEnds": [b["fe"] for b in best["t"]]}}


def measure_appraisal_bars_any(image_path):
    """Warm-fill reader first (works on video frames and screenshots alike),
    then the original colour reader, then the shape reader."""
    m = measure_appraisal_bars_warm(image_path)
    if m:
        return m
    m = measure_appraisal_bars(image_path)
    if m:
        m.setdefault("method", "colour")
        return m
    return measure_appraisal_bars_structural(image_path)


# ---- recovering a run of frames whose bars were not measured -----------------------------------------------------------------------------
# Real traces (three runs, 233 runs of frames with no measurable bars): 74 runs are 4 frames or longer, about 0.7 s, i.e. a whole Pokemon on screen.
# The measured IVs of the same runs contain NO zero at all (1716 bars, lowest value 1, 72 ones), while a zero is expected about as often as a one:
# a bar at 0 has no warm fill, so only two bands exist and the reader (which needs three) gives up on the whole frame. The retry below reads such a
# frame (1) with the relaxed warm reader and (2) against the bar layout measured on the video's own good frames, where a bar with no fill at its
# place is a 0 when the two other bars are found exactly where the layout says. Both mark the read 'low' (the app does not pin a low read).
GAP_RECOVER_MIN_FRAMES = 4    # a run of unmeasured frames this long is a Pokemon on screen, not a screen change
GAP_RECOVER_MIN_AGREE = 2     # consecutive recovered frames with one spread that make a sighting
TEMPLATE_MIN_SAMPLES = 5      # good frames the bar layout needs before it is trusted


def _bar_template(measured):
    """The bar layout of one video (frame size, left edge, full bar width, the three bar rows) as the median over its good warm readings, or None.
    Only readings that located the card at rest agree on the rows: the ones within 3 px of the commonest first row and left edge are kept, and
    they must be at least five and half of the high-confidence warm readings."""
    rows = []
    for m in measured:
        b = (m or {}).get("bands") or {}
        if (m or {}).get("method") == "warm" and m.get("confidence") == "high" and len(b.get("barMids") or []) == 3 and b.get("size"):
            rows.append((tuple(b["size"]), b["x0"], b["width"], list(b["barMids"])))
    if len(rows) < TEMPLATE_MIN_SAMPLES:
        return None
    size = max({r[0] for r in rows}, key=lambda s: sum(1 for r in rows if r[0] == s))
    rows = [r for r in rows if r[0] == size]
    y0, x0 = _median([r[3][0] for r in rows]), _median([r[1] for r in rows])
    rows = [r for r in rows if abs(r[3][0] - y0) <= 3 and abs(r[1] - x0) <= 3]
    if len(rows) < TEMPLATE_MIN_SAMPLES or len(rows) * 2 < sum(1 for m in measured if (m or {}).get("method") == "warm" and m.get("confidence") == "high"):
        return None
    return {"size": list(size), "x0": int(round(_median([r[1] for r in rows]))), "width": int(round(_median([r[2] for r in rows]))),
            "mids": [_median([r[3][k] for r in rows]) for k in range(3)]}


def measure_appraisal_bars_template(image_path, template):
    """Read a frame against a known bar layout: two bars with fill at the layout's rows (left edge on the layout's, drift under 0.35) and the third
    with no warm pixel at all along its row is a 0 on that bar. Anything else (no bars at the layout, one or three empty bars, a bar starting
    elsewhere, a different frame size) is None. Always 'low' confidence, method 'template'. Never reads a frame whose layout it does not know."""
    if not template:
        return None
    try:
        img = Image.open(image_path).convert("RGB")
    except Exception:
        return None
    W, H = img.size
    if [W, H] != list(template["size"]):
        return None
    px = img.load()
    white = _frame_white_point(img)
    min_chroma = max(8, int(round(0.14 * white)))
    min_run = max(4, int(round(W * 0.01)))
    x0, width = template["x0"], template["width"]
    max_gap = int(round(W * 0.02))
    x_lo, x_hi = max(0, x0 - 6), min(W, x0 + int(width * 1.04) + 1)
    raw, empty = [], []
    for k, mid in enumerate(template["mids"]):
        y = int(round(mid))
        votes = []
        for yy in (y - 1, y, y + 1):
            if not 0 <= yy < H:
                return None
            runs = _warm_runs(px, yy, x_lo, x_hi, min_chroma, min_run)
            if not runs:
                votes.append(None)
            elif runs[0][0] <= x0 + 4:
                votes.append(_one_bar(runs, max_gap)[-1][1])
            else:
                return None          # something warm that does not start at the bar's left edge: not this card
        if all(v is None for v in votes):
            empty.append(k)
            raw.append(0.0)
        elif any(v is None for v in votes):
            return None              # fill on some rows of the bar and none on others: not a clean read
        else:
            fe = _median(votes)
            if fe - x0 + 1 > width * 1.04:
                return None
            raw.append(15.0 * (fe - x0 + 1) / width)
    if len(empty) != 1:
        return None
    full = [v for k, v in enumerate(raw) if k not in empty]
    drift = max(abs(v - round(v)) for v in full)
    ivs = [int(round(v)) for v in raw]
    if drift > 0.35 or any(v < 0 or v > 15 for v in ivs):
        return None
    cands = []
    for k, (v, iv) in enumerate(zip(raw, ivs)):
        alt = [iv]
        nb = iv + (1 if v > iv else -1)
        if k not in empty and abs(v - iv) > 0.2 and 0 <= nb <= 15:
            alt.append(nb)
        cands.append(alt)
    return {"atk": ivs[0], "def": ivs[1], "sta": ivs[2], "raw": [round(v, 3) for v in raw], "rawSegment": [None, None, None],
            "maxDrift": round(drift, 3), "rowSpread": 0.0, "confidence": "low", "candidates": cands, "method": "template",
            "bands": {"x0": x0, "width": width, "white": white, "barMids": list(template["mids"]), "barYs": [int(round(v)) for v in template["mids"]],
                      "size": [W, H], "emptyBars": empty}}


def _recover_bars(image_path, template=None):
    """The retry reading of one frame the normal readers found nothing on: relaxed warm reader, then the layout reader. None when both fail."""
    return measure_appraisal_bars_warm(image_path, relaxed=True) or measure_appraisal_bars_template(image_path, template)


def _recover_gap_hits(frames, hits, min_frames=GAP_RECOVER_MIN_FRAMES, measure=None):
    """Retry the frames of every run of `min_frames` or more consecutive frames with no measured bars. `hits` are the (index, path, measurement) of the
    frames that did measure. Returns (hits including the recovered frames, in frame order; {index: measurement} of the recovered). A recovered frame is
    only ever a low confidence read of its OWN pixels: nothing is borrowed from the neighbouring frames (they show other Pokemon), and nothing is
    guessed for a frame the retry cannot read. `measure(path)` defaults to _recover_bars with the layout of the video's own good frames."""
    have = {i for i, _, _ in hits}
    todo, start = [], None
    for i in range(len(frames) + 1):
        blank = i < len(frames) and i not in have
        if blank and start is None:
            start = i
        elif not blank and start is not None:
            if i - start >= min_frames:
                todo.extend(range(start, i))
            start = None
    if not todo:
        return hits, {}
    if measure is None:
        import functools
        measure = functools.partial(_recover_bars, template=_bar_template([m for _, _, m in hits]))
    got = {}
    for i, m in zip(todo, _parallel_map(measure, [frames[i] for i in todo])):
        if m:
            got[i] = dict(m, confidence="low")
    # A real Pokemon stays on screen for several frames, so a recovered read counts only when at least GAP_RECOVER_MIN_AGREE consecutive frames
    # give the same spread: one odd frame of a card sliding past is not a sighting.
    keep, run = {}, []
    for i in sorted(got) + [None]:
        if run and (i is None or i != run[-1] + 1 or any(got[i][k] != got[run[-1]][k] for k in ("atk", "def", "sta"))):
            if len(run) >= GAP_RECOVER_MIN_AGREE:
                keep.update({j: got[j] for j in run})
            run = []
        if i is not None:
            run.append(i)
    got = keep
    if got:
        print(f"[Bars] retried {len(todo)} frames of {sum(1 for _ in _gap_runs(have, len(frames), min_frames))} long runs without bars: "
              f"{len(got)} read at low confidence")
    return sorted(hits + [(i, frames[i], m) for i, m in got.items()], key=lambda h: h[0]), got


def _gap_runs(have, n_frames, min_frames=1):
    """(first, last) of every run of consecutive frames not in `have`, at least `min_frames` long."""
    start = None
    for i in range(n_frames + 1):
        blank = i < n_frames and i not in have
        if blank and start is None:
            start = i
        elif not blank and start is not None:
            if i - start >= min_frames:
                yield (start, i - 1)
            start = None


def _dump_bar_diagnostics(frames, out_dir="data/debug_bars", hits=None):
    """Save real frames and print the row structure the shape reader works from.

    A wrong IV tells you the reader is wrong but not why. The run traces below
    show the actual dark-runs per row, so a mis-sized segment (which is what
    turns a true 15 into a 6) is visible directly instead of inferred.
    """
    if not frames:
        return
    try:
        _fresh_debug_dir(out_dir)
        n = len(frames)
        # The frames that DID measure are the informative ones — a wrong width
        # is only visible on a frame the reader actually locked onto. Dump those
        # first, then fill up to 3 with evenly spaced others.
        picks = [p for _, p, _ in (hits or [])][:3]
        spread = ([frames[n // 4], frames[n // 2], frames[(3 * n) // 4]]
                  if n > 3 else list(frames[:3]))
        for p in spread:
            if len(picks) >= 3:
                break
            if p not in picks:
                picks.append(p)
        measured_by_path = {p: m for _, p, m in (hits or [])}
        for idx, path in enumerate(picks):
            img = Image.open(path).convert("RGB")
            W, H = img.size
            img.save(os.path.join(out_dir, f"frame_{idx + 1}.png"))
            px = img.load()
            m = measured_by_path.get(path)
            tag = "  MEASURED" if m else ""
            print(f"[Bars][debug] frame_{idx + 1}.png  {W}x{H}{tag}")
            if m:
                print(f"[Bars][debug]   read {m.get('atk')}/{m.get('def')}/"
                      f"{m.get('sta')} method={m.get('method')} "
                      f"raw={m.get('raw')} seg={m.get('rawSegment')} "
                      f"bands={m.get('bands')}")
            min_run = max(6, int(W * 0.02))
            wide = int(W * 0.20)
            rows = []
            for y in range(int(H * 0.30), H, 3):
                runs = _row_dark_runs(px, y, W, min_run)
                if not runs:
                    continue
                widths = [r[1] - r[0] + 1 for r in runs]
                # Two shapes matter: a segmented bar (2-4 runs) and a solid
                # long run (a bar whose gaps the encoder smoothed away). The
                # old filter caught only the first and capped at the first 20
                # matching rows, which on a tall phone frame never got past
                # the sprite \u2014 the bars sit below everything it printed.
                if len(runs) <= 4 or max(widths) >= wide:
                    rows.append((y, runs, widths))
            if rows:
                stepr = max(1, len(rows) // 24)
                for y, runs, widths in rows[::stepr][:12]:
                    print(f"[Bars][debug]   y={y} n={len(runs)} runs={runs} widths={widths}")
                print(f"[Bars][debug]   {len(rows)} candidate rows total "
                      f"(showing every {stepr})")
            else:
                print("[Bars][debug]   no row produced bar-like runs \u2014 the bars are "
                      "not being separated from the background at all")
        print(f"[Bars][debug] wrote {len(picks)} frame(s) to {out_dir}/")
    except Exception as e:
        print(f"[Bars][debug] diagnostics failed: {e}")


def _parallel_map(fn, items, chunksize=16):
    """[fn(x) for x in items], spread across the runner's CPU cores when there are enough items. ex.map keeps the input order, so the result is
    the same list the plain loop gives; any trouble with the pool falls back to the plain loop."""
    items = list(items)
    n = min(os.cpu_count() or 1, 8)
    if n > 1 and len(items) > 40:
        try:
            from concurrent.futures import ProcessPoolExecutor
            with ProcessPoolExecutor(max_workers=n) as ex:
                return list(ex.map(fn, items, chunksize=chunksize))
        except Exception as exc:  # noqa: BLE001
            print(f"[Bars] parallel work unavailable ({exc}); doing it one frame at a time")
    return [fn(x) for x in items]


def _pixel_digest(path):
    """A digest of the decoded RGB pixels (and size) of a frame, or None when it cannot be read. Every bar reader opens the frame as RGB and
    looks at nothing else (not the file name, not its bytes), so two frames with the same digest measure identically."""
    try:
        import hashlib
        with Image.open(path) as im:
            rgb = im.convert("RGB")
            return "%dx%d:" % rgb.size + hashlib.blake2b(rgb.tobytes(), digest_size=16).hexdigest()
    except Exception:  # noqa: BLE001 - an unreadable frame is simply measured (it reads as no bars)
        return None


def _measure_all(frames):
    """measure_appraisal_bars_any over every frame, spread across the runner's CPU cores. Pure per-frame pixel work, so processes scale it almost
    linearly. A frame whose decoded pixels are identical to the previous frame's (a screen that did not change between two samples) takes that
    frame's result, copied, instead of being measured again: the measurement is a function of the pixels alone, so the result is the same."""
    frames = list(frames)
    if len(frames) <= 1:
        return [measure_appraisal_bars_any(p) for p in frames]
    digests = _parallel_map(_pixel_digest, frames)
    todo, src = [], []          # todo: indexes measured; src[i]: the index whose result frame i takes
    for i, d in enumerate(digests):
        if i and d is not None and d == digests[i - 1]:
            src.append(src[i - 1])
        else:
            src.append(i)
            todo.append(i)
    done = dict(zip(todo, _parallel_map(measure_appraisal_bars_any, [frames[i] for i in todo])))
    if len(todo) < len(frames):
        print(f"[Bars] {len(frames) - len(todo)} of {len(frames)} frames identical to the one before: measured once")
    import copy
    return [done[j] if j == i else copy.deepcopy(done[j]) for i, j in enumerate(src)]


_CP_TABLES = None


def _load_cp_tables():
    """(CPM, BASE_STATS, BASE_STATS_BY_FORM) read from pokemon-mechanics.js, the one place these tables live ({}, {}, {} when unreadable).
    CPM maps level -> multiplier, BASE_STATS dex -> [atk, def, sta], BASE_STATS_BY_FORM dex -> [[atk, def, sta], ...] for the forms."""
    global _CP_TABLES
    if _CP_TABLES is None:
        _CP_TABLES = ({}, {}, {})
        try:
            js = (Path(__file__).resolve().parent / "pokemon-mechanics.js").read_text(encoding="utf-8")

            def block(name):
                a = js.index("const " + name + " = {")
                return js[a:js.index("};", a)]
            cpm = {float(k): float(v) for k, v in re.findall(r"(\d+(?:\.\d+)?)\s*:\s*(\d*\.\d+)", block("CPM"))}
            base = {int(d): [int(x) for x in (a, b, c)]
                    for d, a, b, c in re.findall(r"(\d+):\[(\d+),(\d+),(\d+)\]", block("BASE_STATS"))}
            forms = {}
            for d, a, b, c in re.findall(r'"(\d+)_[^"]+":\[(\d+),(\d+),(\d+)\]', block("BASE_STATS_BY_FORM")):
                forms.setdefault(int(d), []).append([int(a), int(b), int(c)])
            _CP_TABLES = (cpm, base, forms)
        except (OSError, ValueError) as e:
            print(f"[Check] WARNING: no CP tables for the CP/HP check ({e})")
    return _CP_TABLES


def _dex_of(dex_by_name, name):
    """Dex number of a species name from the table keyed by lower-case name, or None. A name the game shows without its form suffix ("Deoxys" for
    the table's "Deoxys-normal") resolves when exactly one table entry is that name plus a "-form" suffix."""
    low = _fold_name(name)
    dex = dex_by_name.get(low)
    if dex is None and low:
        forms = {d for k, d in dex_by_name.items() if k.startswith(low + "-")}
        if len(forms) == 1:
            dex = forms.pop()
    return dex


def _cp_hp_options(name, spreads):
    """Every (cp, hp) a Pokemon of this species can show with one of these IV spreads at any level, over every form's base stats.
    None when the species or the tables are unknown (the check then says nothing)."""
    cpm, base, forms = _load_cp_tables()
    _, dex_by_name = _load_size_tables()
    dex = _dex_of(dex_by_name, name)
    if not cpm or dex is None or dex not in base:
        return None
    bases = [base[dex]] + [b for b in forms.get(dex, []) if b != base[dex]]
    out = set()
    for b in bases:
        for atk, dfn, sta in spreads:
            for m in cpm.values():
                a, d, s = b[0] + atk, b[1] + dfn, b[2] + sta
                out.add((max(10, int(a * (d ** 0.5) * (s ** 0.5) * m * m / 10)), max(10, int(s * m))))
    return out


def _read_spreads(it):
    """The IV spreads a reading allows: the measured one, or every combination of the per-stat alternates of an unsure read (capped)."""
    sets = it.get("ivCandidateSets")
    if isinstance(sets, list) and len(sets) == 3 and all(isinstance(x, list) and x for x in sets):
        combos = [(a, b, c) for a in sets[0] for b in sets[1] for c in sets[2]]
        if len(combos) <= 64:
            return combos
    return [(it["atkIV"], it["defIV"], it["staIV"])]


def _cp_hp_possible(name, cp, hp):
    """Can a Pokemon of this species show this CP with this HP for ANY IVs? CP rises with every IV, so at each level whose HP
    can be `hp` the possible CPs lie between the all-zero and the all-15 spread. None when the species or the tables are unknown."""
    cpm, base, forms = _load_cp_tables()
    _, dex_by_name = _load_size_tables()
    dex = _dex_of(dex_by_name, name)
    if not cpm or dex is None or dex not in base or cp is None or hp is None:
        return None
    for b in [base[dex]] + [f for f in forms.get(dex, []) if f != base[dex]]:
        for m in cpm.values():
            if not any(max(10, int((b[2] + s) * m)) == hp for s in range(16)):
                continue
            lo = max(10, int(b[0] * (b[1] ** 0.5) * (b[2] ** 0.5) * m * m / 10))
            hi = max(10, int((b[0] + 15) * ((b[1] + 15) ** 0.5) * ((b[2] + 15) ** 0.5) * m * m / 10))
            if lo <= cp <= hi:
                return True
    return False


def check_read(it):
    """How does an appraisal sighting's CP/HP read sit with the game's own arithmetic? Returns one of:
    'bad_read'    no IVs at all could give this CP with this HP: the CP or HP was misread (a truncated CP such as 64 for 648)
    'iv_conflict' the CP/HP is possible but not for the IVs measured off the bars: one of the two is wrong, which one is not knowable here
    'ok'          the measured IVs can give this CP and HP
    'unknown'     species or tables missing, or CP/HP not read"""
    ok = _cp_hp_possible(it.get("name"), it.get("cp"), it.get("hp"))
    if ok is None:
        return "unknown"
    if not ok:
        return "bad_read"
    if it.get("atkIV") is None or it.get("defIV") is None or it.get("staIV") is None:
        return "ok"
    opts = _cp_hp_options(it.get("name"), _read_spreads(it))
    if opts is not None and (it["cp"], it["hp"]) not in opts:
        return "iv_conflict"
    return "ok"


def _near_cps(read, cand):
    """Is `cand` the read CP with one digit changed, or the read CP as a prefix (one or two digits missing at the end: a truncated read)? A one-digit change needs a read of three digits or more."""
    r, c = str(read), str(cand)
    if r == c:
        return False
    if len(c) > len(r):
        return len(c) - len(r) <= 2 and c.startswith(r)
    return len(r) >= 3 and len(c) == len(r) and sum(x != y for x, y in zip(r, c)) == 1


def _repair_cp(it):
    """The one CP this sighting can have when its read CP is impossible, or None. Candidates are the (cp, hp) pairs the measured IVs give at some
    level; those with the read HP and a CP one digit away from the read (or the read as a prefix) count first. With no such pair, the CPs alone
    count (HP kept: it may be the one misread). Only a single candidate CP is used."""
    if it.get("cp") is None or it.get("hp") is None:
        return None
    opts = _cp_hp_options(it.get("name"), _read_spreads(it)) if _has_ivs(it) else None
    if not opts:
        return None
    for pool in ([o for o in opts if o[1] == it["hp"]], list(opts)):
        cps = {c for c, _ in pool if _near_cps(it["cp"], c)}
        if len(cps) == 1:
            return cps.pop()
        if cps:
            return None
    return None


def _repair_hp(it):
    """The one HP that this CP and the measured IVs allow when it differs from the read HP by one, or None."""
    opts = _cp_hp_options(it.get("name"), _read_spreads(it)) if _has_ivs(it) else None
    hps = {h for c, h in (opts or ()) if c == it.get("cp")}
    if len(hps) == 1:
        hp = hps.pop()
        if it.get("hp") is not None and abs(hp - it["hp"]) == 1:
            return hp
    return None


def _has_ivs(it):
    """Only a read that came off the bars (it carries the candidate spreads the bar measurement allowed) is trusted to repair a CP/HP:
    bare IVs with no such record are not evidence enough to change a number. A read with the card mid-swipe (cardMoving) is not trusted either."""
    if it.get("cardMoving"):
        return False   # real run 48828224337: the bars of a mid-swipe read were still filling or the neighbour's (Houndour atk 6 against 1 at rest), so the CPs repaired from them were wrong
    sets = it.get("ivCandidateSets")
    return (isinstance(sets, list) and len(sets) == 3 and all(isinstance(x, list) and x for x in sets)
            and all(isinstance(it.get(k), int) for k in ("atkIV", "defIV", "staIV")))


READ_STATS = {}   # numbers of the last finalize_reads call (re-read sightings, extra frames sent, fixed, suspect), for the run log


def finalize_reads(items, reader=None, other_frames=None):
    """Names snapped to real species, then every sighting's CP/HP checked.
    A CP/HP that no IVs could give is read again from the sighting's other frames (up to two) and the three readings voted; the vote is taken
    only when it is possible (cpFixed). Failing that, the one CP the measured IVs allow within a digit of the read (or the read as a truncated prefix) is used
    (cpFixed, the read kept as cpRead); a HP one off from the only HP the CP and IVs allow is corrected (hpFixed, hpRead). Otherwise the item keeps its read and carries cpSuspect, never a guess. A read that fits the game
    but not the IVs measured off the bars carries ivSuspect (the app's solver treats it as a contradiction instead of pinning it).
    A read that fits the game but not the measured IVs (iv_conflict, and no one-off HP repair) is re-read the same way: a fresh reading that
    fits both replaces it (cpFixed); otherwise it stays ivSuspect.
    `reader(paths)` returns one {name, cp, hp} per path (default: the Gemini identifier); `other_frames(item)` its extra frame paths
    (the pipeline offers the settled frames of the sighting there, nearest the reference frame first)."""
    reader = reader or _identify_frames
    clean_video_items(items)
    counts = {"ok": 0, "fixed": 0, "suspect": 0, "iv_conflict": 0, "unknown": 0}
    stats = READ_STATS
    stats.clear()
    stats.update(reread=0, extra_frames=0, fixed=0, suspect=0)
    for it in items:
        status = check_read(it)
        if status == "iv_conflict" and _repair_hp(it) is None:
            extra = other_frames(it) if other_frames else it.get("_groupPaths") or []
            extra = [p for p in extra if p != it.get("_framePath")][:2]
            if extra:
                stats["reread"] += 1
                stats["extra_frames"] += len(extra)
                for r in (r for r in reader(extra) if r):
                    cand = dict(it, cp=r.get("cp"), hp=r.get("hp"))
                    if r.get("cp") is not None and r.get("hp") is not None and check_read(cand) == "ok":
                        print(f"[Check] {it['name']}: cp{it.get('cp')} hp{it.get('hp')} does not fit the measured IVs -> re-read cp{r['cp']} hp{r['hp']}")
                        it["cp"], it["hp"] = r["cp"], r["hp"]
                        it["cpFixed"] = True
                        counts["fixed"] += 1
                        stats["fixed"] += 1
                        status = "ok"
                        break
        if status == "bad_read":
            extra = other_frames(it) if other_frames else it.get("_groupPaths") or []
            extra = [p for p in extra if p != it.get("_framePath")][:2]
            if extra:
                stats["reread"] += 1
                stats["extra_frames"] += len(extra)
            reads = [r for r in (reader(extra) if extra else []) if r]
            seen = [(it.get("cp"), it.get("hp"))] + [(r.get("cp"), r.get("hp")) for r in reads if r.get("cp") is not None and r.get("hp") is not None]
            picks = []
            for cp, hp in seen[1:] + seen[:1]:          # a fresh reading is preferred to the one already known to be impossible
                if _cp_hp_possible(it.get("name"), cp, hp) and (cp, hp) not in picks:
                    picks.append((cp, hp))
            voted = None
            if picks:
                voted = max(picks, key=lambda c: (seen.count(c), -picks.index(c)))
            if voted:
                print(f"[Check] {it['name']}: cp{it.get('cp')} hp{it.get('hp')} is impossible -> re-read cp{voted[0]} hp{voted[1]}")
                it["cp"], it["hp"] = voted
                it["cpFixed"] = True
                counts["fixed"] += 1
                stats["fixed"] += 1
                status = check_read(it)
            elif (fixed_cp := _repair_cp(it)) is not None:
                print(f"[Check] {it['name']}: cp{it.get('cp')} hp{it.get('hp')} is impossible; the measured IVs allow only cp{fixed_cp} nearby -> repaired")
                it["cpRead"], it["cp"] = it["cp"], fixed_cp
                it["cpFixed"] = True
                counts["fixed"] += 1
                stats["fixed"] += 1
                status = check_read(it)
            else:
                it["cpSuspect"] = True
                counts["suspect"] += 1
                stats["suspect"] += 1
                print(f"[Check] {it['name']}: cp{it.get('cp')} hp{it.get('hp')} is impossible and no other frame gave a possible read - kept, marked cpSuspect")
                continue
        if status == "iv_conflict" and (fixed_hp := _repair_hp(it)) is not None:
            print(f"[Check] {it['name']}: hp{it.get('hp')} is one off for cp{it.get('cp')} and the measured IVs -> hp{fixed_hp}")
            it["hpRead"], it["hp"] = it["hp"], fixed_hp
            it["hpFixed"] = True
            counts["fixed"] += 1
            stats["fixed"] += 1
            status = check_read(it)
        if status == "iv_conflict":
            it["ivSuspect"] = True
            counts["iv_conflict"] += 1
        elif status != "bad_read":
            counts[status] += 1
    print(f"[Check] CP/HP: {counts['ok']} fit, {counts['fixed']} repaired by a re-read, {counts['suspect']} impossible (kept, flagged), "
          f"{counts['iv_conflict']} fit the game but not the measured IVs, {counts['unknown']} not checkable")
    return items


# ---- CP vote across the frames of a sighting ----------------------------------------------------------------------------------------------
# Real trace: a Noivern (true CP 2828, HP 169, bars 14/13/13) came out as cp2833 + ivSuspect: the reference frame read no CP, the one retry batch
# read a digit wrong, and nothing else was looked at. finalize_reads re-reads at most two other frames; a read that still does not fit stays
# suspect. This second pass reads up to CP_VOTE_FRAMES more frames of the same sighting for the reads that are still unsettled, then votes.
CP_VOTE_FRAMES = 5     # other frames of one sighting read by the vote


def _keep_group_frames(it, grp):
    """Remember every frame of the sighting (private, removed before writing), so the CP vote can read the ones the first reads did not use."""
    it.update(_allPaths=[g[1] for g in grp])


def _unsettled_cp(it):
    """Is this read's CP still in doubt after finalize_reads: a CP the game rejects (cpSuspect) or one that contradicts the measured IVs (ivSuspect)?
    A read with no CP at all is left to the retry batch of _fill_incomplete_identities (it already read two more frames, and nothing was there to vote on)."""
    return it.get("cp") is not None and (bool(it.get("cpSuspect")) or bool(it.get("ivSuspect")))


def _vote_frames(it, n=CP_VOTE_FRAMES):
    """Up to n frames of the sighting other than its reference frame, evenly spread over the group (the same frames every run)."""
    ps = [p for p in (it.get("_allPaths") or []) if p != it.get("_framePath")]
    if len(ps) <= n:
        return ps
    return [ps[round(k * (len(ps) - 1) / (n - 1))] for k in range(n)] if n > 1 else ps[:1]


def _tally_cp_votes(it, reads):
    """Settle one read's CP from the votes. `reads` are the fresh {name, cp, hp} of its other frames (the read already held votes once, last). Rules:
      1. a (cp, hp) the measured IVs allow (check_read 'ok'): the one most reads gave, a tie going to the earlier (fresh) read;
      2. no read fits: the CP most reads gave (at least two, no tie) when exactly one CP the measured IVs allow with the voted HP is one digit from
         it (or it is a truncated prefix of it): that CP and that HP;
      3. otherwise nothing is chosen (the read keeps its flags).
    Returns (kind, (cp, hp) or None, {(cp, hp): votes}) with kind "fit", "near" or None. A read without bars off a measurement never gets a vote."""
    votes = {}
    held = {"cp": it.get("cpRead", it.get("cp")), "hp": it.get("hpRead", it.get("hp"))}
    for r in [r for r in reads if r] + [held]:
        if r.get("cp") is not None and r.get("hp") is not None:
            votes[(r["cp"], r["hp"])] = votes.get((r["cp"], r["hp"]), 0) + 1
    if not votes or not _has_ivs(it):
        return None, None, votes
    clean = {k: v for k, v in it.items() if k not in ("cpSuspect", "ivSuspect")}
    order = list(votes)
    fits = [k for k in order if check_read(dict(clean, cp=k[0], hp=k[1])) == "ok"]
    if fits:
        return "fit", max(fits, key=lambda k: (votes[k], -order.index(k))), votes
    by_cp = {}
    for (cp, hp), n in votes.items():
        by_cp[cp] = by_cp.get(cp, 0) + n
    top = sorted(by_cp.items(), key=lambda kv: -kv[1])
    if top[0][1] >= 2 and (len(top) == 1 or top[0][1] > top[1][1]):
        cp = top[0][0]
        hps = {}
        for (_, h), n in votes.items():
            hps[h] = hps.get(h, 0) + n
        if len(hps) == 1 or sorted(hps.values())[-1] > sorted(hps.values())[-2]:
            hp = max(hps, key=lambda h: hps[h])
            opts = _cp_hp_options(it.get("name"), _read_spreads(it)) or ()
            near = {c for c, h in opts if h == hp and _near_cps(cp, c)}
            if len(near) == 1:
                return "near", (near.pop(), hp), votes
    return None, None, votes


def _set_voted_cp(it, cp, hp):
    """Write a voted CP/HP: the replaced values kept as cpRead / hpRead, cpFixed set, and the flags the old read carried (cpSuspect, ivSuspect, cpMissing,
    hpMissing) lifted, because the new read fits the game and the measured IVs."""
    if it.get("cp") is not None and it["cp"] != cp:
        it.setdefault("cpRead", it["cp"])
    if it.get("hp") is not None and it["hp"] != hp:
        it.setdefault("hpRead", it["hp"])
    it.update(cp=cp, hp=hp, cpFixed=True)
    for k in ("cpSuspect", "ivSuspect", "cpMissing", "hpMissing", "cpCandidates"):
        it.pop(k, None)


def vote_cp_reads(items, reader=None, n_frames=CP_VOTE_FRAMES):
    """The CP vote over every read still unsettled after finalize_reads (cpSuspect, ivSuspect) that has measured bars with the card at rest:
    one reader batch for all of them, up to n_frames other frames each. A vote that settles (_tally_cp_votes) rewrites cp/hp through _set_voted_cp.
    Never writes a CP the IVs and HP do not allow, and leaves every other read alone. Returns the number of reads settled."""
    reader = reader or _identify_frames
    todo = [it for it in items if _unsettled_cp(it) and _has_ivs(it) and it.get("barConfidence") != "low" and _name_usable(it.get("name")) and _vote_frames(it, n_frames)]
    if not todo:
        return 0
    flat = [(k, p) for k, it in enumerate(todo) for p in _vote_frames(it, n_frames)]
    print(f"[Check] CP vote: {len(todo)} reads still unsettled, reading {len(flat)} other frames of them in one batch")
    reads = reader([p for _, p in flat]) or []
    n_set = 0
    for k, it in enumerate(todo):
        mine = [r for (j, _), r in zip(flat, reads) if j == k and isinstance(r, dict)]
        kind, pick, votes = _tally_cp_votes(it, mine)
        _trace_note(it, "cpVotes", {"%s/%s" % key: n for key, n in votes.items()})
        if not kind:
            continue
        old = (it.get("cp"), it.get("hp"))
        _set_voted_cp(it, *pick)
        n_set += 1
        print(f"[Check] {it.get('name')}: cp{old[0]} hp{old[1]} -> cp{pick[0]} hp{pick[1]} by vote over {sum(votes.values())} reads ({kind})")
    print(f"[Check] CP vote settled {n_set} of {len(todo)}")
    return n_set


# Appraisal stillness is judged on the regions we READ, never the whole frame: the Pokemon's 3D model idles and sparkles all the time.
# Fractions of the frame (x0, y0, x1, y1); the CP and name/HP strips are the layout of the game's appraisal screen (UNVERIFIED on real
# video: adjust here), the bar band comes from the bar measurement when it located the bars and from the fallback fraction otherwise.
# Tight on purpose (real run #61: the old wide boxes took in the animated trainer avatar, the PvP tag, the weight/type row, the moving arc and
# the status area, so nothing was ever still): only the CP digits, only the name text + HP bar/text, only the three bars.
APPRAISAL_CP_STRIP = (0.35, 0.05, 0.58, 0.10)
APPRAISAL_NAMEHP_STRIP = (0.37, 0.395, 0.69, 0.485)
APPRAISAL_TEXT_STRIPS = (APPRAISAL_CP_STRIP, APPRAISAL_NAMEHP_STRIP)
APPRAISAL_BAR_FALLBACK = (0.12, 0.765, 0.47, 0.87)
# Stillness threshold for the appraisal strips only (the grid keeps GRID_STILL_DIFF 0.7): the strips are small, so the 48x16 thumbnail averages
# little and i.i.d. compression-like noise of sigma 3 measures up to ~1.0 between frames; a bar growing or a CP digit changing is well above 1.2.
APPRAISAL_STILL_DIFF = 1.2
APPRAISAL_SETTLE_MIN = 3     # consecutive still frames (regions unchanged, spread unchanged) that count as settled
_REGION_CACHE = {}


def _appraisal_named_boxes(m, W, H):
    """[(label, (x0, y0, x1, y1))] for the three watched regions in pixels, in the order cp, namehp, bars (nothing filtered out)."""
    (a, b, c, d), (e, f, g, h) = APPRAISAL_TEXT_STRIPS
    named = [("cp", (int(a * W), int(b * H), int(c * W), int(d * H))), ("namehp", (int(e * W), int(f * H), int(g * W), int(h * H)))]
    bands = (m or {}).get("bands") or {}
    ys = bands.get("barYs")
    if ys and bands.get("x0") is not None and bands.get("width"):
        named.append(("bars", (max(0, int(bands["x0"])), max(0, int(min(ys) - 0.01 * H)),
                               min(W, int(bands["x0"] + bands["width"])), min(H, int(max(ys) + 0.04 * H)))))
    else:
        a, b, c, d = APPRAISAL_BAR_FALLBACK
        named.append(("bars", (int(a * W), int(b * H), int(c * W), int(d * H))))
    return named


def _appraisal_boxes(m, W, H):
    """Pixel boxes (x0, y0, x1, y1) of the regions read off an appraisal frame: the CP/name/HP strips and the bar band."""
    return [bx for _, bx in _appraisal_named_boxes(m, W, H) if bx[2] - bx[0] >= 4 and bx[3] - bx[1] >= 4]


SETTLE_DEBUG_DIR = os.environ.get("POGO_SETTLE_DEBUG_DIR", "data/debug_settle")   # the annotated region image; tests point this at a temp dir
SETTLE_DEBUG_MAX_W = 900
SETTLE_DEBUG_MAX_BYTES = 290_000
_SETTLE_DEBUG_COLOURS = {"cp": (0, 255, 0), "namehp": (0, 128, 255), "bars": (255, 0, 0)}   # green, blue, red


def _write_settle_debug(path, m, settled, out_dir=None, name="regions.png"):
    """Draw the three watched rectangles (bar band red, CP strip green, name/HP strip blue, labelled) on one sighting's frame and save a
    small PNG (<= 900 px wide, palette, under ~290 KB) to `out_dir`, so the strip guesses can be checked by eye from one real run.
    Logs the frame size and the rectangles in pixels. Never raises: a failure is logged and the extraction goes on."""
    try:
        from PIL import ImageDraw
        out_dir = out_dir or SETTLE_DEBUG_DIR
        img = Image.open(path).convert("RGB")
        W, H = img.size
        named = _appraisal_named_boxes(m, W, H)
        print(f"[Settled] {'settled' if settled else 'fallback'} frame {W}x{H} px; watched rectangles (x0,y0,x1,y1): "
              + "; ".join(f"{k}={bx}" for k, bx in named))
        os.makedirs(out_dir, exist_ok=True)
        dest = os.path.join(out_dir, name)
        for ncol, wmax in ((128, SETTLE_DEBUG_MAX_W), (48, SETTLE_DEBUG_MAX_W), (24, 640), (12, 480)):   # smaller only if the file is too big
            sc = min(1.0, wmax / float(W))
            small = img.resize((max(1, int(W * sc)), max(1, int(H * sc)))) if sc < 1.0 else img
            # palette image: the screenshot in ncol colours plus the overlay colours, so the lines stay pure and the file small
            pal = small.quantize(colors=ncol, dither=Image.Dither.NONE)
            flat = list(pal.getpalette() or [])[:ncol * 3]
            flat += [0] * (ncol * 3 - len(flat))
            idx = {}
            for k, col in list(_SETTLE_DEBUG_COLOURS.items()) + [("text", (255, 255, 255)), ("ink", (0, 0, 0))]:
                idx[k] = len(flat) // 3
                flat += list(col)
            pal.putpalette(flat)
            d = ImageDraw.Draw(pal)
            for k, (x0, y0, x1, y1) in named:
                box = [round(x0 * sc), round(y0 * sc), round(x1 * sc) - 1, round(y1 * sc) - 1]
                for t in range(3):
                    d.rectangle([box[0] + t, box[1] + t, box[2] - t, box[3] - t], outline=idx[k])
                label = {"cp": "CP strip", "namehp": "name/HP strip", "bars": "bar band"}[k]
                d.rectangle([box[0] + 3, box[1] + 3, box[0] + 3 + 8 * len(label) + 4, box[1] + 17], fill=idx["ink"])
                d.text((box[0] + 5, box[1] + 5), label, fill=idx[k])
            pal.save(dest, format="PNG", optimize=True)
            if os.path.getsize(dest) <= SETTLE_DEBUG_MAX_BYTES:
                break
        print(f"[Settled] region image written: {dest} ({os.path.getsize(dest) // 1024} KB)")
    except Exception as exc:  # noqa: BLE001 - a debug image never costs an extraction
        print(f"[Settled] debug image not written: {exc}")


def _region_signature(path, m):
    """One grayscale thumbnail per read region of the frame (cached): what the stillness test compares, the model area left out."""
    key = (str(path), repr(sorted((m or {}).get("bands", {}).get("barYs", []) or [])), (m or {}).get("bands", {}).get("x0"))
    hit = _REGION_CACHE.get(key)
    if hit is None:
        img = Image.open(path).convert("L")
        hit = [list(img.crop(bx).resize((48, 16)).getdata()) for bx in _appraisal_boxes(m, *img.size)]
        _REGION_CACHE[key] = hit
    return hit


def _region_distances(a, b):
    """Mean grey difference of each region (cp, namehp, bars order) between two signatures. Mean over the 48x16 thumbnail, which averages
    H.264 compression noise down while a bar growing or a digit changing stays well above APPRAISAL_STILL_DIFF."""
    return [sum(abs(x - y) for x, y in zip(ra, rb)) / len(ra) for ra, rb in zip(a, b)]


def _region_distance(a, b):
    """The largest mean grey difference over the regions: a change confined to one small strip is not averaged away by the others."""
    return max(_region_distances(a, b))


def _settle_stats_line(grps, n=3):
    """One short log line: for the first `n` sightings, the per-strip (cp/namehp/bars) max change between consecutive frames, i.e. what
    decided stillness (still when all are <= APPRAISAL_STILL_DIFF). For tuning from a log. Never raises."""
    parts = []
    try:
        for grp in grps[:n]:
            if len(grp) < 2:
                continue
            sigs = [_region_signature(g[1], grp[-1][2]) for g in grp]
            mx = [0.0] * len(sigs[0])
            for a, b in zip(sigs, sigs[1:]):
                mx = [max(u, v) for u, v in zip(mx, _region_distances(a, b))]
            parts.append("/".join(f"{v:.2f}" for v in mx) + f" ({len(grp)}f)")
    except Exception as exc:  # noqa: BLE001
        parts.append(f"unavailable: {exc}")
    return f"[Settled] max change per strip cp/namehp/bars (still if all <= {APPRAISAL_STILL_DIFF}) for the first sightings: " + "; ".join(parts)


def _settled_reference(grp):
    """(entry, path, settled, other_paths) for one sighting `grp` (adjacent frames with the same measured spread, [(idx, path, m)]).
    settled is True when the group has a run of at least APPRAISAL_SETTLE_MIN frames in which the READ regions (bars, CP and name/HP strips)
    do not change (the grid's stillness walk, `_still_runs`, on region thumbnails): the reference entry is the LAST frame of the last such run
    (bars filled, no sprite over the CP) and other_paths are the run's earlier frames, nearest first, for a re-read vote.
    Otherwise the middle frame and the group's other frames, as before."""
    mid = grp[len(grp) // 2]
    if len(grp) >= APPRAISAL_SETTLE_MIN:
        by_path = {g[1]: g for g in grp}
        m = grp[-1][2]
        try:
            runs = _still_runs([g[1] for g in grp], lambda f: _region_signature(f, m), _region_distance, APPRAISAL_STILL_DIFF,
                               min_len=APPRAISAL_SETTLE_MIN)
        except Exception as exc:  # noqa: BLE001 - an unreadable frame never costs the sighting
            print(f"[Settled] stillness test failed ({exc}); using the middle frame")
            runs = []
        if runs:
            run = runs[-1]
            return by_path[run[-1]], run[-1], True, list(reversed(run[:-1]))
    return mid, mid[1], False, [g[1] for g in grp]


# The detail card of the appraisal screen slides sideways when the player swipes to the next Pokemon. A frame caught mid-swipe has the card
# shifted (its left edge near 19% of the width instead of 2.6%, the right edge off screen), so the CP and the name/HP strip are cut off or
# misaligned. A frame at rest has the white card spanning CARD_REST_LEFT..CARD_REST_RIGHT of the width (measured on real 1206 px wide frames:
# 0.026..0.970; mid-swipe frames show 0.0..0.76, 0.11..1.0, 0.19..1.0, 0.29..1.0). All fractions, so any resolution works.
CARD_REST_LEFT = 0.026
CARD_REST_RIGHT = 0.970
CARD_REST_TOL = 0.02          # fraction of the width the card edges may sit off the resting x
CARD_ROWS = (0.36, 0.40)      # fractions of the height: just under the card top, above the weight/type row, name text only breaks the run
CARD_LUMA_MIN = 150           # grey level of the card (white, still above this under the screen's dim overlay)
CARD_SOLID = 0.70             # fraction of the pixels between the two edges that must be light (the card is white; text and icons are the rest)
CARD_MIN_RUN = 0.05           # fraction of the width: a light run narrower than this (a sparkle, an icon) is not the card
CARD_OFFSET_MIN_RUN = 0.20    # fraction of the width: the card run _card_offset trusts is at least this wide (a sliver is not the card)
CARD_TEXT_GAP = 0.04          # fraction of the width: gaps this narrow inside the card (name text, icons) do not end the run


def _card_edges(gray, y):
    """(left, right): the outermost edges of the light runs (each at least CARD_MIN_RUN of the width) on pixel row y of the grayscale image, as
    fractions of the width; None when the row has none. A card pushed sideways shows its neighbour's sliver at the far edge, so it reads as off rest."""
    w = gray.size[0]
    row = list(gray.crop((0, y, w, y + 1)).getdata())
    runs, start = [], None
    for x, v in enumerate(row):
        if v >= CARD_LUMA_MIN and start is None:
            start = x
        elif v < CARD_LUMA_MIN and start is not None:
            runs.append([start, x])
            start = None
    if start is not None:
        runs.append([start, w])
    merged = []
    for r in runs:
        if merged and r[0] - merged[-1][1] <= CARD_TEXT_GAP * w:
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    if not merged:
        return None
    wide = [r for r in merged if r[1] - r[0] >= CARD_MIN_RUN * w]
    if not wide:
        return None
    a, b = wide[0][0], wide[-1][1]
    if sum(1 for v in row[a:b] if v >= CARD_LUMA_MIN) < CARD_SOLID * (b - a):   # busy background, not a card: most of the span must be light
        return None
    return a / w, b / w


def _band_stats(a, x0, x1, y0, y1):
    """The pixels of the fractional box x0..x1 / y0..y1 of the 2-D array `a` (at least one pixel each way)."""
    h, w = a.shape
    xa, ya = int(round(x0 * w)), int(round(y0 * h))
    xb, yb = max(xa + 1, int(round(x1 * w))), max(ya + 1, int(round(y1 * h)))
    return a[ya:yb, xa:xb]


# Edge-band template (second opinion next to _card_edges' two single rows): the resting card has a thin dark-background band outside each of its
# left/right edges and a card-light band just inside them, and its top edge sits at one height at both top corners. Fractions only: the card's contents
# differ per Pokemon, the background is a gradient and the resolution varies, so nothing here compares pixels with a reference sheet; the card's own
# light level is measured per frame and the background is judged against it (CARD_EDGE_CONTRAST grey levels, real frames: card 158 vs background <= 126).
CARD_BAND_ROWS = (0.36, 0.44)          # fractions of the height: below the card top, above the weight/type row
CARD_BAND_OUT_L = (0.0, 0.016)         # outside the resting left edge (0.026)
CARD_BAND_IN_L = (0.036, 0.058)        # just inside it
CARD_BAND_OUT_R = (0.984, 1.0)         # outside the resting right edge (0.970)
CARD_BAND_IN_R = (0.940, 0.962)        # just inside it
CARD_EDGE_CONTRAST = 24               # grey levels the card must stand above the background band
CARD_BAND_FRAC = 0.90                 # fraction of a band's pixels on its expected side of the midpoint
CARD_TOP_RANGE = (0.25, 0.42)         # fractions of the height where the card's top edge may sit
CARD_TOP_AGREE = 0.02                 # fraction of the height: left and right top corners must sit at the same height
CARD_TOP_X_L = (0.04, 0.10)
CARD_TOP_X_R = (0.90, 0.96)


def _card_top(a, xr, y_from, thr):
    """Fraction of the height of the card's top edge at the x range `xr`: walk up from `y_from` (inside the card) until the row's median grey drops
    below `thr`. None when the walk leaves the plausible range without finding the edge (light all the way up: not a resting card top)."""
    h, w = a.shape
    xa, xb = int(round(xr[0] * w)), max(int(round(xr[0] * w)) + 1, int(round(xr[1] * w)))
    y = int(h * y_from)
    lo = int(h * CARD_TOP_RANGE[0])
    while y >= lo:
        if float(sorted(a[y, xa:xb].tolist())[(xb - xa) // 2]) < thr:
            return (y + 1) / h
        y -= 1
    return None


def _card_edge_bands(img):
    """The edge-band template check of the resting card on a PIL image or path: True (looks like a resting card), False (it does not), None (cannot
    tell: the frame shows no light card interior near the edges, so the older two-row test decides alone). Needs numpy."""
    import numpy as np
    gray = (img if hasattr(img, "convert") else Image.open(img)).convert("L")
    a = np.asarray(gray)
    y0, y1 = CARD_BAND_ROWS
    il, ir = _band_stats(a, *CARD_BAND_IN_L, y0, y1), _band_stats(a, *CARD_BAND_IN_R, y0, y1)
    ol, orr = _band_stats(a, *CARD_BAND_OUT_L, y0, y1), _band_stats(a, *CARD_BAND_OUT_R, y0, y1)
    m_il, m_ir, m_ol, m_or = (float(np.median(b)) for b in (il, ir, ol, orr))
    if m_il < CARD_LUMA_MIN or m_ir < CARD_LUMA_MIN:
        return None
    for inner, outer, m_in, m_out in ((il, ol, m_il, m_ol), (ir, orr, m_ir, m_or)):
        mid = (m_in + m_out) / 2.0
        if m_in - m_out < CARD_EDGE_CONTRAST:                       # the background band is as light as the card: a neighbour's sliver
            return False
        if float((outer < mid).mean()) < CARD_BAND_FRAC or float((inner >= mid).mean()) < CARD_BAND_FRAC:
            return False
    # top corners: the card's top edge is found at both and sits at one height; a corner that never finds it (light above) is not a resting card
    yl = _card_top(a, CARD_TOP_X_L, y0, (m_il + m_ol) / 2.0)
    if yl is None:
        return False
    yr = _card_top(a, CARD_TOP_X_R, y0, (m_ir + m_or) / 2.0)
    if yr is not None and abs(yl - yr) > CARD_TOP_AGREE:
        return False
    return True


def _card_at_rest_rows(img):
    """The older test: True only when the white detail card's left and right edges, on each of the CARD_ROWS pixel rows, are within CARD_REST_TOL of
    CARD_REST_LEFT / CARD_REST_RIGHT (fractions of the width). `img` is a PIL image or a path. An unreadable frame is not at rest."""
    try:
        gray = (img if hasattr(img, "convert") else Image.open(img)).convert("L")
        h = gray.size[1]
        for f in CARD_ROWS:
            e = _card_edges(gray, min(h - 1, int(h * f)))
            if e is None or abs(e[0] - CARD_REST_LEFT) > CARD_REST_TOL or abs(e[1] - CARD_REST_RIGHT) > CARD_REST_TOL:
                return False
        return True
    except Exception:  # noqa: BLE001 - a frame that cannot be read is never picked for being at rest
        return False


def _card_at_rest(img):
    """True only when the white detail card sits at its resting position: the two-row edge test (_card_at_rest_rows) AND the edge-band template
    (_card_edge_bands) both agree. When the band check cannot tell (None) or fails to run, the two-row test decides alone, as before.
    `img` is a PIL image or a path. An unreadable frame is not at rest."""
    try:
        gray = (img if hasattr(img, "convert") else Image.open(img)).convert("L")
    except Exception:  # noqa: BLE001
        return False
    if not _card_at_rest_rows(gray):
        return False
    try:
        return _card_edge_bands(gray) is not False
    except Exception:  # noqa: BLE001 - the second opinion never costs the first
        return True


def _card_offset(img):
    """How far the detail card sits from its resting place, as a fraction of the frame width (positive: pushed right, negative: pushed left), or None
    when it cannot be told. The CP line, the name and the HP line all slide with the card, so this is how far to move the read strips. On a frame
    caught mid-swipe the light rows under the card top hold the card and a sliver of its neighbour; the card is the widest run, and the edge of it
    that is not on the frame's border gives the shift (real 1206 px frames: runs 0.159..1.0 -> +0.133, 0.0..0.76 -> -0.21). `img` is a PIL image or a path."""
    try:
        import numpy as np
        gray = (img if hasattr(img, "convert") else Image.open(img)).convert("L")
        a = np.asarray(gray)
        h, w = a.shape
        found = []
        for f in CARD_ROWS:
            row = a[min(h - 1, int(h * f))] >= CARD_LUMA_MIN
            runs, start = [], None
            for x in range(w):
                if row[x] and start is None:
                    start = x
                elif not row[x] and start is not None:
                    runs.append([start, x])
                    start = None
            if start is not None:
                runs.append([start, w])
            merged = []
            for r in runs:
                if merged and r[0] - merged[-1][1] <= CARD_TEXT_GAP * w:
                    merged[-1][1] = r[1]
                else:
                    merged.append(r)
            wide = [r for r in merged if r[1] - r[0] >= CARD_OFFSET_MIN_RUN * w]
            if not wide:
                return None
            lo, hi = max(wide, key=lambda r: r[1] - r[0])
            lo, hi = lo / w, hi / w
            if lo > CARD_REST_LEFT + CARD_REST_TOL:
                found.append(lo - CARD_REST_LEFT)
            elif hi < CARD_REST_RIGHT - CARD_REST_TOL:
                found.append(hi - CARD_REST_RIGHT)
            else:
                found.append(0.0)
        return found[0] if abs(found[0] - found[1]) <= 0.02 else None
    except Exception:  # noqa: BLE001 - an unreadable frame has no offset
        return None


def _nearest_rest_order(grp, offsets=None):
    """The entries of one sighting `grp` ([(idx, path, m)]) closest to resting first: smallest card offset (_card_offset), the middle frame
    breaking ties; a frame whose offset cannot be told comes last. Used for a sighting with no frame at rest, whose reference (and re-read frames)
    should be the least shifted one, not the middle one."""
    mid = len(grp) // 2
    def key(i):
        dx = offsets[grp[i][1]] if offsets is not None and grp[i][1] in offsets else _card_offset(grp[i][1])
        return (1, 0.0, abs(i - mid), i) if dx is None else (0, abs(dx), abs(i - mid), i)
    return [grp[i] for i in sorted(range(len(grp)), key=key)]


def _rest_reference(grp, at_rest=None):
    """(entry, path, at_rest_others) for one sighting `grp` ([(idx, path, m)]) when some frame has the card at rest: the at-rest frame nearest
    the middle, and the group's other at-rest frames, nearest the middle first (the re-read candidates). None when no frame is at rest.
    `at_rest` ({path: bool}) holds results already worked out (in a process pool); a path not in it is tested here."""
    mid = len(grp) // 2
    order = sorted(range(len(grp)), key=lambda i: (abs(i - mid), i))
    rest = [grp[i] for i in order if (at_rest[grp[i][1]] if at_rest is not None and grp[i][1] in at_rest else _card_at_rest(grp[i][1]))]
    if not rest:
        return None
    return rest[0], rest[0][1], [g[1] for g in rest[1:]]


def check_cp(it):
    """The CP/HP arithmetic check of one appraisal sighting against the game's formulas (species base stats and the CP multiplier table, both read from
    pokemon-mechanics.js by _load_cp_tables): 'ok', 'bad_read' (no IVs could give this CP with this HP), 'iv_conflict' or 'unknown'. See check_read."""
    return check_read(it)


CARD_DEBUG_DIR = os.environ.get("POGO_CARD_DEBUG_DIR", "data/debug_card")   # summary.json + a few cardMoving samples; tests point this at a temp dir
CARD_DEBUG_SAMPLES = 12
CARD_DEBUG_SAMPLE_W = 320


def _write_card_debug(groups, refs, rest_refs, n_frames, out_dir=None):
    """Write data/debug_card/summary.json (one row per sighting: its frame count, how many frames had the card at rest, the frame chosen, cardMoving)
    and up to CARD_DEBUG_SAMPLES small JPEGs of sightings with no frame at rest (spread evenly over the run), so a run's cardMoving count can be
    explained from the repo without the full frames. Never raises."""
    try:
        out_dir = out_dir or CARD_DEBUG_DIR
        os.makedirs(out_dir, exist_ok=True)
        for name in os.listdir(out_dir):                      # one run's files only, never a pile
            if name == "summary.json" or name.startswith("moving_"):
                os.remove(os.path.join(out_dir, name))
        rows = []
        for i, (grp, ref, rr) in enumerate(zip(groups, refs, rest_refs)):
            m = grp[0][2]
            rows.append({"sighting": i + 1, "frames": len(grp), "firstFrame": grp[0][0], "lastFrame": grp[-1][0],
                         "atRestFrames": (1 + len(rr[2])) if rr else 0, "chosenFrame": ref[0][0], "chosenIsMiddle": ref[0] is grp[len(grp) // 2],
                         "cardMoving": not rr, "spread": [m["atk"], m["def"], m["sta"]]})
        def hist(sel):
            h = {}
            for r in sel:
                h[str(r["frames"])] = h.get(str(r["frames"]), 0) + 1
            return dict(sorted(h.items(), key=lambda kv: int(kv[0])))
        moving = [r for r in rows if r["cardMoving"]]
        step = max(1, len(moving) / float(CARD_DEBUG_SAMPLES))
        picks = [moving[int(k * step)] for k in range(min(CARD_DEBUG_SAMPLES, len(moving)))]
        files = []
        for r in picks:
            img = Image.open(refs[r["sighting"] - 1][1]).convert("RGB")
            img.thumbnail((CARD_DEBUG_SAMPLE_W, CARD_DEBUG_SAMPLE_W * 3))
            name = "moving_%03d_frame%d.jpg" % (r["sighting"], r["chosenFrame"])
            img.save(os.path.join(out_dir, name), quality=70)
            files.append(name)
        summary = {"frames": n_frames, "framesWithBars": sum(r["frames"] for r in rows), "sightings": len(rows),
                   "atRestSightings": len(rows) - len(moving), "cardMovingSightings": len(moving),
                   "framesPerSighting": {"atRest": hist(r for r in rows if not r["cardMoving"]), "cardMoving": hist(moving)},
                   "samples": files, "rows": rows}
        with open(os.path.join(out_dir, "summary.json"), "w", encoding="utf-8") as fh:
            json.dump(summary, fh, separators=(",", ":"))
        print(f"[Card] debug summary written: {out_dir}/summary.json ({len(rows)} sightings, {len(files)} cardMoving sample images)")
    except Exception as exc:  # noqa: BLE001 - a debug aid never costs an extraction
        print(f"[Card] debug summary not written: {exc}")


def _mark_card_moving(it):
    """No frame of the sighting had the card at rest: the read comes from the middle frame, whose CP/name strip may be cut off."""
    it.update(cardMoving=True)


def _mark_incomplete(it):
    """The identity read had no CP and/or no HP (a sprite or circle over the strip): keep the sighting with those fields null and say so, so the
    app can match it on the name and the measured IVs instead of losing a Pokemon whose bars were measured."""
    if it.get("cp") is None:
        it.update(cp=None, cpMissing=True)
    if it.get("hp") is None:
        it.update(hp=None, hpMissing=True)


def _set_cp_candidates(it, cps):
    it.update(cpCandidates=list(cps))


CP_CANDIDATES_MAX = 12    # more candidate CPs than this say nothing useful: the field is left off
INCOMPLETE_RETRY_FRAMES = 2   # other frames of one group offered to the single retry batch


def _missing_fields(obj):
    """The identity fields ('name', 'cp', 'hp') an identification result lacks, in that order; all three for no result."""
    obj = obj if isinstance(obj, dict) else {}
    return tuple(k for k in ("name", "cp", "hp") if obj.get(k) is None or obj.get(k) == "")


# First words of the table's multi-word species ("Sandy Shocks", "Great Tusk", "Mr-mime"): a lone "Sandy" or "Great" is a clipped name, not a species.
_MULTIWORD_FIRST = frozenset((
    "brute", "chi", "chien", "flutter", "gouging", "great", "hakamo", "ho", "iron", "jangmo", "kommo", "mime", "mr", "nidoran",
    "porygon", "raging", "roaring", "sandy", "scream", "slither", "tapu", "ting", "type", "walking", "wo"))


def _fold_name(name):
    """Lower-case with accents stripped: "Flabébé" -> "flabebe" (the table keys are plain ASCII)."""
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFKD", str(name or "").strip().lower()) if not unicodedata.combining(c))


def _name_usable(name):
    """A name the species table knows (after canonical_name's near-miss snapping), so the app has something to match on. Accepts a table key, a species the
    table lists with a form suffix ("Pumpkaboo" for "pumpkaboo-average"), or a word of a key; never a clipped prefix ("Drago", "Sandy")."""
    if not name or not isinstance(name, str):
        return False
    fixed, _ = canonical_name(name)
    low = _fold_name(fixed)
    if not low:
        return False
    if low in _NAME_LOWER or any(w in _NAME_LOWER for w in low.replace("-", " ").split()):
        return True
    return low not in _MULTIWORD_FIRST and any(k.startswith(low + "-") for k in _NAME_LOWER)


def _merge_identity(reads):
    """One {name, cp, hp} from several reads of the same Pokemon, field by field: the value most reads agree on, the earliest read winning a tie
    (the reference frame's read comes first). A field no read has stays None."""
    out = {}
    for k in ("name", "cp", "hp"):
        vals = [r.get(k) for r in reads if isinstance(r, dict) and r.get(k) not in (None, "")]
        keys = [str(v).strip().lower() for v in vals]
        if not vals:
            out[k] = None
            continue
        best = max(range(len(vals)), key=lambda n: (keys.count(keys[n]), -n))
        out[k] = vals[best]
    return out


def _retry_paths(grp, ref_path, others, n=INCOMPLETE_RETRY_FRAMES):
    """Up to n other frames of a sighting to re-read an incomplete identity from: the ones kept as at rest / settled first (`others`), then the rest
    of the group nearest to rest."""
    picks = [p for p in others if p != ref_path]
    if len(picks) < n:
        try:
            more = [g[1] for g in _nearest_rest_order(grp)]
        except Exception:  # noqa: BLE001 - an unreadable frame never costs the sighting
            more = [g[1] for g in grp]
        picks += [p for p in more if p != ref_path and p not in picks]
    return picks[:n]


def _fill_incomplete_identities(groups, refs, identified, reader=None):
    """A sighting whose identification lacks the name, CP or HP is read again from other frames of its group, all of them in ONE extra batch, and the
    reads are merged per field (_merge_identity). Returns a new list (same order) with the merged reads; complete reads are untouched."""
    reader = reader or _identify_frames
    todo = [i for i, got in enumerate(identified) if not _usable_read(got)]
    if not todo:
        return list(identified)
    extra = {i: _retry_paths(groups[i], refs[i][1], refs[i][3]) for i in todo}
    flat = [(i, p) for i in todo for p in extra[i]]
    print(f"[Bars] {len(todo)} sightings with an incomplete identity: re-reading them from {len(flat)} other frames in one batch")
    reads = reader([p for _, p in flat]) if flat else []
    out = list(identified)
    n_better = 0
    for i in todo:
        mine = [r for (j, _), r in zip(flat, reads) if j == i and isinstance(r, dict)]
        merged = _merge_identity([identified[i]] + mine)
        before = len(_missing_fields(identified[i]))
        if len(_missing_fields(merged)) < before:
            n_better += 1
        out[i] = merged
    print(f"[Bars] the re-read filled in at least one missing field for {n_better} of {len(todo)} sightings")
    return out


def _cp_candidates(it):
    """Every CP this Pokemon can have, at any level, whose HP is the read HP, for the species and the measured IV spreads (the same tables and
    spreads check_read uses); sorted. [] when the species, the HP or the IVs are missing, or more than CP_CANDIDATES_MAX would fit."""
    hp = it.get("hp")
    if not isinstance(hp, int) or not _name_usable(it.get("name")):
        return []
    if not all(isinstance(it.get(k), int) for k in ("atkIV", "defIV", "staIV")):
        return []
    opts = _cp_hp_options(it.get("name"), _read_spreads(it))
    cps = sorted({c for c, h in (opts or ()) if h == hp})
    return cps if len(cps) <= CP_CANDIDATES_MAX else []


def _attach_cp_candidates(items):
    """cpCandidates on every read with no CP (cpMissing) or a CP the game's arithmetic rejects (cpSuspect). Never touches cp."""
    n = 0
    for it in items:
        if it.get("cp") is None or it.get("cpSuspect") or it.get("ivSuspect"):
            cps = _cp_candidates(it)
            if cps:
                _set_cp_candidates(it, cps)
                n += 1
    return n


# ---- per-sighting trace (diagnostics only: nothing here changes a read or the reads file) -------------------------------------------
# One record per sighting of the appraisal run, plus one per run of frames with no bars, written as JSON lines to TRACE_DIR/sightings.jsonl
# (and TRACE_DIR/summary.json: counts per outcome). It says where each Pokemon the owner recorded was kept or lost. No images. POGO_TRACE=0 turns it off.
TRACE_DIR = os.environ.get("POGO_TRACE_DIR", "data/debug_trace")
TRACE_OUTCOMES = ("written", "written_incomplete", "dropped_swipe_fragment", "dropped_no_bars", "skipped_no_name",
                  "recovered_low_confidence_bars", "merged_duplicate_into:", "left_out_midswipe_duplicate", "not_identified_batch_failed")
_TRACE = {"records": [], "items": {}, "fps": None}


def _trace_on():
    return os.environ.get("POGO_TRACE", "1") != "0"


def _trace_reset(fps=None):
    _TRACE["records"], _TRACE["items"], _TRACE["fps"] = [], {}, fps


def _trace_set_fps(fps):
    """Frames per second of the extraction (None when the frames were picked by scene detection), for the seconds in the trace."""
    _TRACE["fps"] = fps


def _trace_secs(idx):
    fps = _TRACE["fps"]
    return round(idx / fps, 2) if fps and idx is not None else None


def _trace_read(obj):
    """A read as the identifier gave it: {name, cp, hp}, or None for no read."""
    return {k: obj.get(k) for k in ("name", "cp", "hp")} if isinstance(obj, dict) else None


def _trace_add(rec, item=None):
    """Keep a record; `item` (the written read it belongs to) lets later stages set its outcome by the item itself."""
    if not _trace_on():
        return rec
    _TRACE["records"].append(rec)
    if item is not None:
        _TRACE["items"][id(item)] = (rec, item)
    return rec


def _trace_outcome(item, outcome, reason=""):
    """Set the outcome of the record of `item` (a no-op for an item the run did not trace)."""
    hit = _TRACE["items"].get(id(item))
    if hit:
        hit[0]["outcome"], hit[0]["reason"] = outcome, reason


def _trace_note(item, key, value):
    """Put one more key on the record of `item` (a no-op for an item the run did not trace)."""
    hit = _TRACE["items"].get(id(item))
    if hit:
        hit[0][key] = value


def _trace_alias(new_item, old_item):
    """`new_item` (a merged copy) stands for the record of `old_item` from here on."""
    hit = _TRACE["items"].get(id(old_item))
    if hit:
        _TRACE["items"][id(new_item)] = (hit[0], new_item)


def _trace_final(items):
    """The state of every traced item after the repair stage: the final name/CP/HP, what was repaired, every flag the read carries."""
    for rec, it in list(_TRACE["items"].values()):
        rec["final"] = _trace_read(it)
        rec["flags"] = sorted(k for k, v in it.items() if v is True)
        for k in ("cpFixed", "hpFixed", "cpRead", "hpRead", "cpCandidates"):
            if it.get(k) is not None:
                rec[k] = it[k]


def _trace_write(out_dir=None):
    """sightings.jsonl and summary.json into the trace dir, from the records of this run. Never raises (a trace costs no read)."""
    if not _trace_on():
        return None
    out_dir = out_dir or TRACE_DIR
    try:
        os.makedirs(out_dir, exist_ok=True)
        recs = _TRACE["records"]
        counts = {}
        for r in recs:
            o = str(r.get("outcome") or "")
            o = "merged_duplicate_into" if o.startswith("merged_duplicate_into:") else o
            counts[o] = counts.get(o, 0) + 1
        with open(os.path.join(out_dir, "sightings.jsonl"), "w", encoding="utf-8") as f:
            for r in recs:
                f.write(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n")
        with open(os.path.join(out_dir, "summary.json"), "w", encoding="utf-8") as f:
            json.dump({"records": len(recs), "sightings": sum(1 for r in recs if r.get("kind") == "sighting"),
                       "outcomes": dict(sorted(counts.items()))}, f, indent=2)
        print(f"[Trace] {len(recs)} records ({', '.join(f'{k}: {v}' for k, v in sorted(counts.items()))}) written to {out_dir}/")
        return out_dir
    except Exception as exc:  # noqa: BLE001
        print(f"[Trace] not written: {exc}")
        return None


def _trace_gaps(n_frames, hit_idx):
    """One record per run of consecutive frames with no measurable bars (a Pokemon whose bars never measured is lost here)."""
    start = None
    for i in range(n_frames + 1):
        blank = i < n_frames and i not in hit_idx
        if blank and start is None:
            start = i
        elif not blank and start is not None:
            _trace_add({"kind": "gap", "sighting": None, "firstFrame": start, "lastFrame": i - 1, "frames": i - start,
                        "tFirst": _trace_secs(start), "tLast": _trace_secs(i - 1), "outcome": "dropped_no_bars",
                        "reason": "no appraisal bars measured on these frames"})
            start = None


def _trace_recovered(recovered):
    """Mark the gap records whose frames the retry read: outcome recovered_low_confidence_bars, with the frames and the spread(s) read."""
    if not recovered:
        return
    for r in _TRACE["records"]:
        if r.get("kind") == "gap" and r.get("frames", 0) >= GAP_RECOVER_MIN_FRAMES:
            mine = {i: m for i, m in recovered.items() if r["firstFrame"] <= i <= r["lastFrame"]}
            if mine:
                r["outcome"] = "recovered_low_confidence_bars"
                r["reason"] = "relaxed/layout retry read %d of %d frames (low confidence)" % (len(mine), r["frames"])
                r["recoveredFrames"] = sorted(mine)
                r["recoveredSpreads"] = sorted({"%s/%s/%s" % (m["atk"], m["def"], m["sta"]) for m in mine.values()})
                r["recoveredMethods"] = sorted({m.get("method", "") for m in mine.values()})


def run_appraisal_pipeline(frames):
    """Measure IVs off every frame's appraisal bars, collapse consecutive frames
    showing the same Pokemon, then ask Gemini only for the name/CP/HP on each
    representative frame.

    Attribution is the reason for the one-frame-per-call structure: the spread is
    measured from a specific image, so the name it is joined to has to come from
    that same image. Batching would merge sightings and could pair a spread with
    the wrong Pokemon."""
    _trace_reset(_TRACE["fps"])
    t_bars = time.time()
    measured = _measure_all(frames)
    readings = [(idx, path, m) for idx, (path, m) in enumerate(zip(frames, measured))]
    print(f"[Bars] measured {len(frames)} frames in {(time.time() - t_bars) / 60:.1f} min")
    hits = [(i, p, m) for i, p, m in readings if m]
    print(f"[Bars] Measured appraisal bars on {len(hits)}/{len(frames)} frames")
    _trace_gaps(len(frames), {i for i, _, _ in hits})
    hits, recovered = _recover_gap_hits(frames, hits)
    _trace_recovered(recovered)
    if not hits:
        # Row dumps only on total failure: on healthy runs they wrote a hundred PNGs per import.
        _dump_bar_diagnostics(frames, hits=hits)
        print("[Bars] No appraisal bars found \u2014 falling back to the model-read prompt.")
        items = run_gemini_video_ocr(frames, prompt=APPRAISAL_PROMPT,
                                     merge_key=_merge_key)
        # These spreads are MODEL GUESSES, not measurements. Tagging them is what
        # stops the client pinning them as exact IVs \u2014 which is exactly what
        # produced wrong spreads (Absol read 14/10/13 against a true 14/15/15).
        clean_video_items(items)
        for it in items:
            it["ivSource"] = "model-guess"
        _trace_write()
        return items

    # Group frames into one-Pokemon runs. A run continues only while the frames
    # are ADJACENT in the original recording AND the spread is unchanged.
    #
    # Grouping on the spread alone silently loses Pokemon: identical spreads are
    # common in an appraised collection (15/15/15 and friends), so two different
    # Pokemon would collapse into one group, get one identification call, and
    # the second would never be written out. Requiring adjacency means a gap in
    # frame indices \u2014 the screen changed, or frames between showed no bars \u2014
    # always starts a new Pokemon, whatever the spread happens to be.
    groups, cur = [], [hits[0]]
    for idx, path, m in hits[1:]:
        prev_idx, _, prev = cur[-1]
        same_spread = (m["atk"], m["def"], m["sta"]) == (prev["atk"], prev["def"], prev["sta"])
        if same_spread and (idx - prev_idx) == 1:
            cur.append((idx, path, m))
        else:
            groups.append(cur)
            cur = [(idx, path, m)]
    groups.append(cur)
    print(f"[Bars] {len(groups)} distinct sightings after collapsing consecutive repeat frames")

    # The reference frame of a sighting is read from the END of its settled run (picture still, spread unchanged: the bars have
    # finished filling and the sprite is not mid-animation), found with the same frame-difference stillness the grid uses. No settled
    # run (fps too low, never stops) falls back to the middle frame, as before.
    items = []
    # First choice: a frame with the detail card at rest (one good frame is enough; each Pokemon is on screen under a second). Only a sighting
    # with no such frame goes to the older stillness walk, which itself falls back to the middle frame.
    # The at-rest test opens and scans every frame of every sighting: do it across the cores, once per distinct path, in a fixed order.
    paths = list(dict.fromkeys(g[1] for grp in groups for g in grp))
    at_rest = dict(zip(paths, _parallel_map(_card_at_rest, paths)))
    rest_refs = [_rest_reference(grp, at_rest) for grp in groups]
    settled = [None if rr else _settled_reference(grp) for grp, rr in zip(groups, rest_refs)]
    # A sighting with no frame at rest and none settled is read from the frame nearest to rest: measure those offsets across the cores too.
    need = [grp for grp, st in zip(groups, settled) if st is not None and not st[2] and len(grp) > 1]
    loose = list(dict.fromkeys(g[1] for grp in need for g in grp))
    offsets = dict(zip(loose, _parallel_map(_card_offset, loose)))
    refs, rest_flags = [], []
    for grp, rr, ref in zip(groups, rest_refs, settled):
        if rr:
            refs.append((rr[0], rr[1], False, rr[2]))
        else:
            if not ref[2] and len(grp) > 1:
                # no frame at rest and none settled: read the frame nearest to rest (smallest card offset) and offer the others nearest first
                order = _nearest_rest_order(grp, offsets)
                ref = (order[0], order[0][1], False, [g[1] for g in order[1:]])
            refs.append(ref)
        rest_flags.append(bool(rr))
    n_rest = sum(rest_flags)
    n_mid_rest = sum(1 for grp, rr in zip(groups, rest_refs) if rr and rr[0] is grp[len(grp) // 2])
    print(f"[Card] {len(groups)} sightings: {n_rest} read from a frame with the card at rest ({n_mid_rest} the middle frame, {n_rest - n_mid_rest} another), "
          f"{len(groups) - n_rest} had no frame at rest (kept the middle/settled frame, flagged cardMoving)")
    _write_card_debug(groups, refs, rest_refs, len(frames))
    n_settled = sum(1 for r in refs if r[2])
    print(f"[Settled] {len(groups)} sightings: {n_settled} read from a settled frame, {len(groups) - n_settled} fell back to the middle frame (no still run)")
    print(_settle_stats_line(groups))
    # One annotated image of the watched rectangles for the owner to check by eye (and one for a fallback sighting, if any). Debug only.
    try:
        ok = [r for r in refs if r[2]]
        bad = [r for r in refs if not r[2]]
        if ok:
            _write_settle_debug(ok[0][1], ok[0][0][2], True)
        elif bad:
            _write_settle_debug(bad[0][1], bad[0][0][2], False)
        if ok and bad:
            _write_settle_debug(bad[0][1], bad[0][0][2], False, name="regions_fallback.png")
    except Exception as exc:  # noqa: BLE001
        print(f"[Settled] debug image not written: {exc}")
    paths = [r[1] for r in refs]
    identified = _identify_frames(paths)
    first_reads = [_trace_read(g) for g in identified]
    identified = _fill_incomplete_identities(groups, refs, identified)
    kept_missing, skipped_missing = {}, {}
    for i, grp in enumerate(groups):
        _, path, m = refs[i][0]
        got = identified[i] if isinstance(identified[i], dict) else {}
        missing = _missing_fields(got)
        rec = {"kind": "sighting", "sighting": i, "firstFrame": grp[0][0], "lastFrame": grp[-1][0], "frames": len(grp),
               "tFirst": _trace_secs(grp[0][0]), "tLast": _trace_secs(grp[-1][0]), "readFrame": refs[i][0][0], "atBest": bool(rest_flags[i]),
               "raw": first_reads[i], "reread": _trace_read(got) if _trace_read(got) != first_reads[i] else None,
               "bars": {"atk": m["atk"], "def": m["def"], "sta": m["sta"], "confidence": m["confidence"], "drift": m["maxDrift"],
                        "method": m.get("method", "colour")}}
        if not _name_usable(got.get("name")):
            missing = tuple(k for k in ("name", "cp", "hp") if k == "name" or k in missing)   # an unknown name counts as a missing name
            label = "+".join(missing) or "name"
            skipped_missing[label] = skipped_missing.get(label, 0) + 1
            if len(missing) == 3:
                _trace_add(dict(rec, outcome="not_identified_batch_failed", reason="no read came back for this sighting (batch and single calls failed)"))
            else:
                _trace_add(dict(rec, outcome="skipped_no_name", reason="name not usable (missing %s; read %r)" % (", ".join(missing), got.get("name"))))
            print(f"[Bars] group {i + 1}/{len(groups)}: measured {m['atk']}/{m['def']}/{m['sta']} "
                  f"but no usable name (missing {', '.join(missing) or 'name'}; read {got.get('name')!r} cp{got.get('cp')} hp{got.get('hp')}) \u2014 skipped")
            continue
        it = dict(got)
        if missing:
            label = "+".join(missing)
            kept_missing[label] = kept_missing.get(label, 0) + 1
            print(f"[Bars] group {i + 1}/{len(groups)}: measured {m['atk']}/{m['def']}/{m['sta']} "
                  f"but {', '.join(missing)} missing \u2014 kept with the bars (client matches on the name and IVs)")
            _mark_incomplete(it)
        _trace_add(dict(rec, outcome="written_incomplete" if missing else "written",
                        reason=("kept with %s missing" % ", ".join(missing)) if missing else ""), it)
        it["atkIV"], it["defIV"], it["staIV"] = m["atk"], m["def"], m["sta"]
        it["ivSource"] = "bar-measure"
        it["barRaw"], it["barDrift"] = m["raw"], m["maxDrift"]
        it["barSegmentRaw"] = m["rawSegment"]
        it["barConfidence"] = m["confidence"]
        it["barMethod"] = m.get("method", "colour")
        it["ivCandidateSets"] = m["candidates"]
        it["_framePath"] = path
        it["_groupPaths"] = refs[i][3]
        _keep_group_frames(it, grp)
        if not rest_flags[i]:
            _mark_card_moving(it)
        items.append(it)
        alt = "" if all(len(c) == 1 for c in m["candidates"]) else \
            " alts " + "|".join(",".join(str(v) for v in c) for c in m["candidates"])
        print(f"[Bars] {it.get('name')} cp{it.get('cp')} hp{it.get('hp')} "
              f"\u2192 {m['atk']}/{m['def']}/{m['sta']} "
              f"(drift {m['maxDrift']}, {m.get('method', 'colour')}, {m['confidence']}){alt}")

    finalize_reads(items)
    vote_cp_reads(items)
    n_cands = _attach_cp_candidates(items)
    if kept_missing or skipped_missing:
        fmt = lambda d: ", ".join(f"{k}: {v}" for k, v in sorted(d.items())) or "none"
        print(f"[Bars] incomplete identities after the re-read: kept {sum(kept_missing.values())} with the missing fields null ({fmt(kept_missing)}), "
              f"skipped {sum(skipped_missing.values())} with no usable name ({fmt(skipped_missing)}); {n_cands} carry cpCandidates")
    print(f"[Card] {len(items)} sightings written: {sum(1 for it in items if it.get('cardMoving'))} flagged cardMoving, "
          f"{sum(1 for it in items if it.get('cpFixed'))} cpFixed, {sum(1 for it in items if it.get('cpSuspect'))} cpSuspect")
    print(f"[Settled] {len(items)} sightings read ({n_settled} settled-frame, {len(groups) - n_settled} fallback); "
          f"{READ_STATS.get('reread', 0)} needed a re-read ({READ_STATS.get('extra_frames', 0)} extra frames sent on top of {len(paths)}); "
          f"{READ_STATS.get('fixed', 0)} fixed, {READ_STATS.get('suspect', 0)} left suspect")
    for it in items:
        it.pop("_groupPaths", None)
        it.pop("_allPaths", None)
    _trace_final(items)
    items = _drop_swipe_fragments(items)
    result = _resolve_duplicate_sightings(items)
    _trace_write()
    return result


def _id_crop_image(path):
    """The two strips Gemini needs from one appraisal frame, stacked into one small PIL image: the CP line (APPRAISAL_CROP_CP_STRIP) on top, a grey
    gap, then the name/HP strip (APPRAISAL_CROP_NAMEHP_STRIP), each padded by APPRAISAL_CROP_PAD of the frame on every side and clipped to the frame.
    The CP line, name and HP slide with the detail card, so a frame caught mid-swipe is cropped where the card IS (both strips moved by the card's
    offset, _card_offset), not where it rests: on real frames the resting strips held the whole name/HP line on only 10 of 177 mid-swipe frames.
    None when a strip would be under APPRAISAL_CROP_MIN_PX (the frame is too small or unreadable, or the strip slid off the screen): the caller
    sends the whole frame then."""
    img = Image.open(path)
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")
    W, H = img.size
    dx = _card_offset(img) or 0.0
    if abs(dx) < APPRAISAL_CROP_SHIFT_MIN:
        dx = 0.0
    crops = []
    for x0, y0, x1, y1 in (APPRAISAL_CROP_CP_STRIP, APPRAISAL_CROP_NAMEHP_STRIP):
        box = (max(0, int((x0 + dx - APPRAISAL_CROP_PAD) * W)), max(0, int((y0 - APPRAISAL_CROP_PAD) * H)),
               min(W, int((x1 + dx + APPRAISAL_CROP_PAD) * W) + 1), min(H, int((y1 + APPRAISAL_CROP_PAD) * H) + 1))
        if box[2] - box[0] < APPRAISAL_CROP_MIN_PX or box[3] - box[1] < APPRAISAL_CROP_MIN_PX:
            return None
        crops.append(img.crop(box))
    w = max(c.size[0] for c in crops)
    out = Image.new(img.mode, (w, sum(c.size[1] for c in crops) + APPRAISAL_CROP_GAP_PX), 128 if img.mode == "L" else (128, 128, 128))
    out.paste(crops[0], (0, 0))
    out.paste(crops[1], (0, crops[0].size[1] + APPRAISAL_CROP_GAP_PX))
    return out


def _est_image_tokens(w, h, max_width=1080):
    """Rough Gemini input tokens for one image as image_to_base64_jpeg sends it (downscaled to max_width): 258 for an image within 384 px each way,
    else 258 per 768x768 tile. An estimate for the log, not a bill."""
    if w > max_width:
        h, w = max(1, round(h * max_width / w)), max_width
    if w <= 384 and h <= 384:
        return 258
    return 258 * (-(-w // 768)) * (-(-h // 768))


def _usable_read(obj):
    """A read the pipeline can use: an object with a name, a CP and an HP (the pipeline skips the sighting otherwise)."""
    return bool(isinstance(obj, dict) and obj.get("name") and obj.get("cp") is not None and obj.get("hp") is not None)


def _identify_frames(paths):
    """Read name/CP/HP for a list of frames, one entry per frame, order kept.

    Each frame goes up as a small image of just the two strips Gemini reads (CP, name/HP: _id_crop_image), not the whole frame. A frame whose
    crops cannot be cut is sent whole, and so is any sighting whose crop read comes back unusable (no name, CP or HP): one whole-frame retry.
    Sightings go up in batches of APPRAISAL_ID_BATCH_SIZE and come back indexed; a batch that fails or returns the wrong length is re-read one
    by one for that batch alone. The batches run side by side on one shared model pool (ID_WORKERS at a time, default 6). POGO_ID_CROPS=0
    sends whole frames as before. Logs the base64 chars and the token estimate sent against what whole frames would have cost."""
    import shutil
    out = [None] * len(paths)
    use_crops = os.environ.get("POGO_ID_CROPS", "1") != "0"
    crop_dir = tempfile.mkdtemp(prefix="pogo_idcrop_") if use_crops else None
    lock = threading.Lock()
    stats = {"before_chars": 0, "after_chars": 0, "before_tok": 0, "after_tok": 0, "crops": 0, "whole": 0, "retried": 0}

    def ask(send_paths, kind):
        """One batch (or single call) of send paths of one kind ('crop' or 'full'); returns {local index: object or None}."""
        placed = {}
        crop = kind == "crop"
        if len(send_paths) > 1:
            tmpl = APPRAISAL_ID_CROP_BATCH_PROMPT if crop else APPRAISAL_ID_BATCH_PROMPT
            try:
                got = run_gemini_video_ocr(send_paths, prompt=tmpl.format(n=len(send_paths)), merge=False, shared=True, strict=False)
            except Exception as e:
                print(f"[Bars] batched identification failed ({e}) - falling back to one call per frame")
                got = None
            if got is not None:
                for obj in got:
                    try:
                        i = int(obj.get("i"))
                    except (TypeError, ValueError, AttributeError):
                        continue
                    if 0 <= i < len(send_paths) and i not in placed:
                        placed[i] = obj
                if len(placed) != len(send_paths):
                    print(f"[Bars] batch of {len(send_paths)} returned {len(placed)} usable entries - re-reading the rest individually")
        for n, p in enumerate(send_paths):
            if n in placed:
                continue
            try:
                one = run_gemini_video_ocr([p], prompt=APPRAISAL_ID_CROP_PROMPT if crop else APPRAISAL_ID_PROMPT, merge_key=_merge_key,
                                           shared=True, strict=False)
                placed[n] = one[0] if one else None
            except Exception as e:
                print(f"[Bars] identification failed for one frame ({e})")
                placed[n] = None
        return placed

    def size_of(p):
        with Image.open(p) as im:
            return im.size

    def do_chunk(start):
        chunk = paths[start:start + APPRAISAL_ID_BATCH_SIZE]
        sends = []                       # per frame: the crop file to send, or None for the whole frame
        for k, p in enumerate(chunk):
            send = None
            if use_crops:
                try:
                    im = _id_crop_image(p)
                    if im is not None:
                        send = os.path.join(crop_dir, f"c{start + k:05d}.png")
                        im.save(send)
                except Exception as e:  # noqa: BLE001 - a frame whose crop fails is sent whole
                    print(f"[Bars] crop failed for one frame ({e}) - sending it whole")
                    send = None
            sends.append(send)
        placed_here = {}
        for kind, idx in (("crop", [n for n, sp in enumerate(sends) if sp]), ("full", [n for n, sp in enumerate(sends) if not sp])):
            if not idx:
                continue
            got = ask([sends[n] if kind == "crop" else chunk[n] for n in idx], kind)
            for j, n in enumerate(idx):
                placed_here[n] = got.get(j)
        # an unusable crop read gets one whole-frame retry; the better of the two is kept
        retried = set()
        for n, sp in enumerate(sends):
            if sp and not _usable_read(placed_here.get(n)):
                retried.add(n)
                retry = ask([chunk[n]], "full")[0]
                if _usable_read(retry) or placed_here.get(n) is None:
                    placed_here[n] = retry
        # the log's before/after: what whole frames would have cost against what went up (a retry sent the whole frame on top of the crop)
        try:
            for n, p in enumerate(chunk):
                fsize, full_chars = size_of(p), len(image_to_base64_jpeg(p))
                if sends[n]:
                    after_chars, after_tok = len(image_to_base64_jpeg(sends[n])), _est_image_tokens(*size_of(sends[n]))
                else:
                    after_chars, after_tok = 0, 0
                if sends[n] is None or n in retried:
                    after_chars, after_tok = after_chars + full_chars, after_tok + _est_image_tokens(*fsize)
                with lock:
                    stats["before_chars"] += full_chars
                    stats["before_tok"] += _est_image_tokens(*fsize)
                    stats["after_chars"] += after_chars
                    stats["after_tok"] += after_tok
                    stats["crops" if sends[n] else "whole"] += 1
                    stats["retried"] += 1 if n in retried else 0
        except Exception as e:  # noqa: BLE001 - a log line never costs a read
            print(f"[Bars] send-size estimate failed: {e}")
        return start, placed_here

    starts = list(range(0, len(paths), APPRAISAL_ID_BATCH_SIZE))
    workers = max(1, int(os.environ.get("ID_WORKERS") or 6))
    from concurrent.futures import ThreadPoolExecutor
    t0 = time.time()
    try:
        with ThreadPoolExecutor(max_workers=workers) as ex:
            for start, placed in ex.map(do_chunk, starts):
                for n, obj in placed.items():
                    out[start + n] = obj
    finally:
        if crop_dir:
            shutil.rmtree(crop_dir, ignore_errors=True)
    print(f"[Bars] identified {sum(1 for o in out if o)} of {len(paths)} frames in {(time.time() - t0) / 60:.1f} min")
    if paths and stats["before_chars"]:
        bc, ac = stats["before_chars"], stats["after_chars"]
        print(f"[Bars] identification payload: {bc:,} base64 chars (~{stats['before_tok']:,} tokens) as whole frames -> {ac:,} chars "
              f"(~{stats['after_tok']:,} tokens) as sent ({100 - round(100 * ac / bc)}% fewer chars); {stats['crops']} sent as crops, "
              f"{stats['whole']} whole, {stats['retried']} crop reads unusable and re-read from the whole frame")
    print_shared_pool_summary()
    return out


def _safe_label(key):
    """Filesystem-safe label for a merge key.

    The key is a single string, so joining over it with "-" spaced out every
    character and produced names like `conflict_a-b-r-a-|-3-2-3-|-4-2_1.png`.
    """
    text = key if isinstance(key, str) else "-".join(
        str(p) for p in key if p is not None)
    safe = "".join(c if (c.isalnum() or c in "-_") else "-" for c in text)
    while "--" in safe:
        safe = safe.replace("--", "-")
    return safe.strip("-").lower() or "unknown"


_DEBUG_DIR_READY = set()


def _fresh_debug_dir(out_dir):
    """Create the debug dir, emptying it once per run.

    Without this every run's frames pile up in the repo — 54 PNGs from three
    runs — and it stops being obvious which ones came from the current run.
    """
    os.makedirs(out_dir, exist_ok=True)
    if out_dir in _DEBUG_DIR_READY:
        return
    for name in os.listdir(out_dir):
        if name.lower().endswith(".png"):
            try:
                os.remove(os.path.join(out_dir, name))
            except OSError:
                pass
    _DEBUG_DIR_READY.add(out_dir)


SWIPE_TWIN_REACH = 2   # a mid-swipe fragment sits at most this many sightings away from the at-rest read of the same Pokemon


def _clipped_cp_of(read, full):
    """Is the CP `read` (as a number) a clipped reading of the CP `full`: fewer digits, and the leading digits the same, or the same but for one
    digit when the clipped read keeps three digits or more (the real "148" for 1463)? Equal numbers are not a clip."""
    r, c = str(read), str(full)
    if len(r) >= len(c):
        return False
    return c.startswith(r) or (len(r) >= 3 and sum(x != y for x, y in zip(r, c)) == 1)


def _drop_swipe_fragments(items):
    """Leave out a mid-swipe sighting (cardMoving) that is a clipped copy of the at-rest read next to it. Swiping to the next Pokemon makes the bars
    animate and the card slide, so the frames in between become sightings of their own: a CP cut by the circle overlay or the screen edge ("CP 20"
    for 207), bars that were still filling (6/4/14 against 1/4/14). Real run 48828224337: of the 9 clipped CPs left in the output, 8 had the full
    at-rest read of the same Pokemon one sighting away (same name, same HP, the clipped CP the front of the true one); repairing them from their
    own bars invented CPs that the at-rest reads disprove (Gastly 578 for 581, Slakoth 312 for 309, Bellsprout 767 for 765). The comparison uses what
    was READ (cpRead/hpRead when a repair replaced it). Sightings are in video order; only a neighbour within SWIPE_TWIN_REACH counts."""
    drop = set()
    for i, it in enumerate(items):
        if not it.get("cardMoving"):
            continue
        cp, hp = it.get("cpRead", it.get("cp")), it.get("hpRead", it.get("hp"))
        if cp is None or hp is None:
            continue
        for j in range(max(0, i - SWIPE_TWIN_REACH), min(len(items), i + SWIPE_TWIN_REACH + 1)):
            t = items[j]
            if (j != i and j not in drop and not t.get("cardMoving") and t.get("cp") is not None
                    and str(t.get("name")).lower() == str(it.get("name")).lower()
                    and hp in (t.get("hp"), t.get("hpRead")) and _clipped_cp_of(cp, t["cp"])):
                drop.add(i)
                _trace_outcome(it, "dropped_swipe_fragment", "clipped copy of cp%s read at rest next to it (%s)" % (t["cp"], t.get("name")))
                print(f"[Card] {it.get('name')} cp{cp} hp{hp} read mid-swipe is a clipped copy of cp{t['cp']} read at rest next to it - left out")
                break
    if drop:
        print(f"[Card] {len(drop)} mid-swipe fragments of an at-rest sighting left out")
    return [it for i, it in enumerate(items) if i not in drop]


def _resolve_duplicate_sightings(items, out_dir="data/debug_bars"):
    """Collapse repeat sightings of one individual, and never resolve a
    disagreement silently.

    The same Pokemon can be caught on several non-consecutive frames. When
    those frames measure the SAME spread the extra sightings are just
    confirmation. When they measure DIFFERENT spreads something is wrong and
    which fix applies depends on why: bars still animating in would read short
    (take the largest), while a name/CP/HP misread pulled from a neighbouring
    card during a scroll makes the whole group untrustworthy (take neither).
    Keeping the first sighting — the previous behaviour — picks blind between
    those and pins the result as exact.

    So: agreeing duplicates collapse, disagreeing ones are merged into a single
    entry carrying every measured value as a candidate and flagged for the
    client's picker, and their frames are written out so the cause is visible.
    """
    by_key = {}
    for it in items:
        by_key.setdefault(_merge_key(it), []).append(it)
    out = []
    n_swipe_dropped = 0
    for key, group in by_key.items():
        # Lowest drift first: drift is the distance from the measured bar
        # fractions to whole IVs, so it is a direct measure of whether the
        # reference frame was right. A settled frame lands near 0.00; a frame
        # caught while the bars were still filling in lands high.
        group = sorted(group, key=lambda g: g.get("barDrift") or 0.0)
        # A sighting read with the card mid-swipe (cardMoving) shows bars that are still animating or the neighbour's: on real runs, of the
        # conflicts, nearly all pair one at-rest read with a mid-swipe one, and the at-rest spread matched across fps while the mid-swipe one did not.
        # So when any sighting of this Pokemon was read at rest, only those take part; the mid-swipe ones are left out.
        at_rest = [g for g in group if not g.get("cardMoving")]
        if at_rest and len(at_rest) < len(group):
            n_swipe_dropped += len(group) - len(at_rest)
            for g in group:
                if g.get("cardMoving"):
                    _trace_outcome(g, "left_out_midswipe_duplicate", "same Pokemon (%s) also read with the card at rest" % key)
            group = at_rest
        first = group[0]
        spreads = {(g["atkIV"], g["defIV"], g["staIV"]) for g in group}
        for g in group[1:]:
            _trace_outcome(g, "merged_duplicate_into:" + key, "same spread" if len(spreads) == 1 else "spreads differ (%d)" % len(spreads))
        if len(spreads) == 1:
            first.pop("_framePath", None)
            out.append(first)
            continue
        best_drift = first.get("barDrift") or 0.0
        runner_up = next((g.get("barDrift") or 0.0 for g in group[1:]
                          if (g["atkIV"], g["defIV"], g["staIV"])
                          != (first["atkIV"], first["defIV"], first["staIV"])), None)
        if best_drift <= 0.10 and runner_up is not None and runner_up - best_drift >= 0.08:
            # One frame reads as near-exact whole numbers and the others do
            # not. That is not a tie — the clean frame is the settled one.
            print(f"[Bars] {first.get('name')} cp{first.get('cp')} "
                  f"hp{first.get('hp')}: {len(spreads)} spreads seen, taking "
                  f"{first['atkIV']}/{first['defIV']}/{first['staIV']} "
                  f"(drift {best_drift:.3f} vs {runner_up:.3f})")
            first.pop("_framePath", None)
            out.append(first)
            continue
        label = _safe_label(key)
        print(f"[Bars] CONFLICT {first.get('name')} cp{first.get('cp')} "
              f"hp{first.get('hp')}: {len(spreads)} different spreads measured "
              + " vs ".join("/".join(str(v) for v in s) for s in sorted(spreads))
              + " — flagged for manual pick, not pinned")
        try:
            _fresh_debug_dir(out_dir)
            for n, g in enumerate(group):
                p = g.get("_framePath")
                if p:
                    Image.open(p).save(
                        os.path.join(out_dir, f"conflict_{label}_{n + 1}.png"))
            print(f"[Bars]   wrote {len(group)} conflicting frame(s) to {out_dir}/")
        except Exception as e:
            print(f"[Bars]   could not write conflict frames: {e}")
        merged = dict(first)
        merged["ivCandidateSets"] = [
            sorted({s[i] for s in spreads}) for i in range(3)]
        merged["barConfidence"] = "low"
        merged["ivConflict"] = True
        merged.pop("_framePath", None)
        _trace_alias(merged, first)
        out.append(merged)
    if n_swipe_dropped:
        print(f"[Card] {n_swipe_dropped} mid-swipe sightings left out of the duplicate check because the same Pokemon was also read with the card at rest")
    return out


class GeminiError(Exception):
    def __init__(self, message, status=None, daily=False, transient=False):
        super().__init__(message)
        self.status = status
        self.daily = daily
        # transient = network/transport failure rather than an API verdict.
        self.transient = transient


def _quota_info(err_text):
    """(is_daily, short reason) for a 429 body. Uses the quota ids Google lists in the error details
    (…PerDay… vs …PerMinute…); falls back to scanning the text only when the body has no such ids."""
    ids = re.findall(r"[A-Za-z]+(?:Per|per)(?:Day|Minute|Second)[A-Za-z_\-]*", err_text or "")
    if ids:
        daily = any("perday" in i.lower() for i in ids)
        return daily, ", ".join(sorted({i for i in ids}))[:90]
    daily = bool(re.search(r"PerDay|per day|daily", err_text or "", re.IGNORECASE))
    return daily, ""


def get_gemini_keys():
    """Reads GEMINI_API_KEY_1 / GEMINI_API_KEY_2 (or single GEMINI_API_KEY)."""
    keys = []
    for name in ("GEMINI_API_KEY_1", "GEMINI_API_KEY_2", "GEMINI_API_KEY"):
        v = os.environ.get(name)
        if v and v not in keys:
            keys.append(v)
    return keys


def image_to_base64_jpeg(path, quality=85, max_width=1080):
    """Loads a frame (ffmpeg outputs PNG) and re-encodes as base64 JPEG —
    smaller payload, and Gemini's inline_data expects a mime type we control.

    Downscaling happens HERE rather than at extraction, so the measured frame
    keeps every pixel while the uploaded copy stays small."""
    import io
    import base64
    img = Image.open(path)
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")
    if max_width and img.width > max_width:
        h = max(1, round(img.height * max_width / img.width))
        img = img.resize((max_width, h), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def extract_json_array(reply):
    """Python port of the client's extractJsonArray(): strips markdown fences,
    tolerates preamble/postamble text, and salvages complete objects out of a
    truncated array rather than failing the whole batch."""
    t = (reply or "").strip()
    if not t:
        return None
    t = re.sub(r"^```(?:json)?\s*", "", t, flags=re.IGNORECASE)
    t = re.sub(r"```\s*$", "", t)
    t = t.strip()
    open_br = t.find("[")
    open_cu = t.find("{")
    if open_br < 0 and open_cu < 0:
        return None
    start = open_br if (open_br >= 0 and (open_cu < 0 or open_br < open_cu)) else open_cu
    t = t[start:]
    last_close = max(t.rfind("]"), t.rfind("}"))
    candidates = []
    if last_close >= 0:
        candidates.append(t[:last_close + 1])
    candidates.append(t)
    for c in candidates:
        try:
            v = json.loads(c)
            return v if isinstance(v, list) else [v]
        except (ValueError, TypeError):
            continue
    # Truncated array: salvage whichever complete {...} objects appear before the cut.
    objs = []
    depth = 0
    obj_start = -1
    in_str = False
    esc = False
    for i, ch in enumerate(t):
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
            continue
        if ch == "{":
            if depth == 0:
                obj_start = i
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0 and obj_start >= 0:
                try:
                    objs.append(json.loads(t[obj_start:i + 1]))
                except (ValueError, TypeError):
                    pass
                obj_start = -1
    return objs if objs else None


# Thinking control. Gemini 3 models think by default (the API default level is HIGH), which on a
# plain "read this screen" task only adds latency and burns output tokens. Gemini 3 takes
# `thinkingLevel`; older models take `thinkingBudget`. Sending both is a 400, so each model walks a
# short ladder from the cheapest setting down to "send nothing", and remembers the first rung the
# API accepts.
_THINK_RUNG = {}


def _think_ladder(model):
    m = re.match(r"gemini-(\d+)", model)
    if m and int(m.group(1)) >= 3:  # Gemini 3 and later use thinkingLevel; 2.x used thinkingBudget
        return [{"thinkingLevel": "minimal"}, {"thinkingLevel": "low"}, None]
    return [{"thinkingBudget": 0}, None]


def call_gemini(prompt_text, images_b64, model, api_key, batch_note="", timeout=None):
    """POSTs one batch of frames to Gemini. Raises GeminiError on failure so
    the caller can rotate keys/models; returns the raw text reply on success."""
    parts = [{"text": prompt_text + batch_note}]
    for data in images_b64:
        parts.append({"inline_data": {"mime_type": "image/jpeg", "data": data}})
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        + model + ":generateContent?key=" + api_key
    )
    ladder = _think_ladder(model)

    def build_body(thinking, json_mime):
        cfg = {"maxOutputTokens": 8192, "temperature": 0}
        if json_mime:
            cfg["responseMimeType"] = "application/json"
        if thinking:
            cfg["thinkingConfig"] = thinking
        return {"contents": [{"role": "user", "parts": parts}], "generationConfig": cfg}

    def post(thinking, json_mime):
        # A read timeout or dropped connection is a TRANSPORT failure, not a
        # bad request: it says nothing about this model or key, and the next
        # attempt may well succeed. Convert to GeminiError so the caller's
        # rotate-and-retry path handles it like any other failure.
        try:
            return requests.post(url, json=build_body(thinking, json_mime), timeout=timeout or REQUEST_TIMEOUT_S)
        except requests.exceptions.RequestException as exc:
            raise GeminiError(f"Gemini transport error: {type(exc).__name__}", transient=True)

    # A 400 means this combination of settings is not accepted (not that the batch is bad):
    # step down the thinking ladder, then drop the JSON mime type as a last resort.
    rung = _THINK_RUNG.get(model, 0)
    resp = post(ladder[rung], True)
    while resp.status_code == 400 and rung < len(ladder) - 1:
        rung += 1
        resp = post(ladder[rung], True)
    if resp.status_code == 400:
        resp = post(ladder[rung], False)
    if resp.status_code != 400:
        _THINK_RUNG[model] = rung

    if resp.ok:
        data = resp.json()
        cands = data.get("candidates") or []
        cand = cands[0] if cands else None
        text_parts = (cand or {}).get("content", {}).get("parts", [])
        text = "".join(p.get("text", "") for p in text_parts if not p.get("thought"))
        if not text:
            raise GeminiError("Gemini returned no text")
        return text

    err_text = resp.text or ""
    if resp.status_code == 429:
        daily, why = _quota_info(err_text)
        raise GeminiError("Gemini 429" + (" (daily quota)" if daily else " (per-minute)") + (f" [{why}]" if why else ""),
                           status=429, daily=daily)
    if resp.status_code == 403:
        raise GeminiError("Gemini refused the key (403) \u2014 enable the Generative "
                           "Language API for this key at aistudio.google.com.", status=403)
    raise GeminiError(f"Gemini {model} error {resp.status_code}: {err_text[:200]}",
                       status=resp.status_code)


def discover_models(keys):
    """Asks the API which models these keys can actually call (one cheap request per key), so a
    model name that does not exist for the account is skipped instead of costing retries."""
    found = set()
    for k in keys:
        try:
            r = requests.get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=" + k, timeout=30)
            if r.ok:
                for m in r.json().get("models", []):
                    if "generateContent" in (m.get("supportedGenerationMethods") or []):
                        found.add(m.get("name", "").replace("models/", ""))
        except requests.exceptions.RequestException:
            pass
    return found


def probe_dead_models(keys, models, timeout=15):
    """Models that no key can call right now. ListModels keeps listing a model for a while after Google
    retires it (the call then answers 404), so every run checks each candidate with a countTokens
    request: it needs no generation quota, and 404/403 on every key means the model is gone for us.
    Anything else (429, 5xx, timeout) says nothing about existence, so that model stays in the cycle."""
    def one(model):
        for k in keys:
            url = ("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":countTokens?key=" + k)
            try:
                r = requests.post(url, json={"contents": [{"parts": [{"text": "hi"}]}]}, timeout=timeout)
            except requests.exceptions.RequestException:
                return False
            if r.status_code not in (403, 404):
                return False
        return True
    models = list(models)
    if not models or not keys:
        return set()
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=min(8, len(models))) as ex:
        return {m for m, dead in zip(models, ex.map(one, models)) if dead}


def active_models(keys, announce=True, per_tier=6):
    """(bulk, verify) models to cycle through, decided fresh on every run: everything the keys can list,
    minus whatever answers 404/403 to a live check. Newest first, up to `per_tier` per tier, so a model
    Google retires drops out and a new one joins without any edit here."""
    avail = discover_models(keys)
    if avail and announce:
        print("[Gemini] models listed for these keys (flash family): "
              + ", ".join(sorted(m for m in avail if "flash" in m)))
    bulk, verify = gemini_pool.choose_models(avail, max_bulk=per_tier + 4, max_verify=per_tier + 4)
    dead = probe_dead_models(keys, bulk + verify) if avail else set()
    if dead and announce:
        print("[Gemini] retired / unavailable, left out of the cycle: " + ", ".join(sorted(dead)))
    bulk = [m for m in bulk if m not in dead][:per_tier]
    verify = [m for m in verify if m not in dead][:per_tier]
    if announce:
        print("[Gemini] active models: bulk " + (", ".join(bulk) or "-") + " | verify " + (", ".join(verify) or "-"))
    return bulk, verify


def _merge_key(item):
    # Two different individuals of one species can share a CP; the HP tells them
    # apart (the client matches the same way).
    key = (str(item["name"]).lower() + "|"
           + ("?" if item.get("cp") is None else str(item.get("cp")))
           + "|" + ("?" if item.get("hp") is None else str(item.get("hp"))))
    if (item.get("cp") is None or item.get("hp") is None) and all(isinstance(item.get(k), int) for k in ("atkIV", "defIV", "staIV")):
        # name + "?" says too little to call two reads one individual: a read missing its CP or HP merges only with a read of the same bars
        key += "|iv%s/%s/%s" % (item["atkIV"], item["defIV"], item["staIV"])
    return key


_SHARED_POOL = {}
_SHARED_LOCK = threading.Lock()


def _build_pool(keys, announce=True):
    # Which models can these keys actually call? A name that does not exist for the account is
    # dropped up front instead of costing a 404 and a retry on every batch.
    # Model names are not hardcoded: active_models() lists what the keys can call, drops models Google
    # has retired (live check) and returns the rest newest first. Built-in names are only the fallback
    # when ListModels is unreachable.
    bulk_models, verify_models = active_models(keys, announce=announce)
    tiers = {}
    if not bulk_models:  # no cheap model available: let the stronger ones carry the bulk work
        bulk_models, verify_models = verify_models, []
        tiers = {m: "bulk" for m in bulk_models}
    return bulk_models, verify_models, gemini_pool.Pool(keys, bulk_models + verify_models, tiers=tiers)


def _model_pool(keys, shared):
    """(bulk models, verify models, pool). shared=True reuses ONE pool for the whole process, so many small
    calls (the IV import makes hundreds) list models once, share per-lane pacing and remember which lanes are
    out of quota instead of rediscovering that on every call."""
    if not shared:
        return _build_pool(keys)
    with _SHARED_LOCK:
        if _SHARED_POOL.get("keys") != tuple(keys):
            bulk, verify, pool = _build_pool(keys)
            _SHARED_POOL.update(keys=tuple(keys), bulk=bulk, verify=verify, pool=pool)
            print(f"[Gemini] shared pool: bulk {bulk}; verify {verify}; {len(pool.lanes)} lanes")
        return _SHARED_POOL["bulk"], _SHARED_POOL["verify"], _SHARED_POOL["pool"]


def print_shared_pool_summary():
    pool = _SHARED_POOL.get("pool")
    if pool:
        print("[Gemini] lanes after the import:")
        for row in pool.summary():
            print("   " + row)


def preflight_gemini(keys):
    """Cheap check before any heavy work: can at least one cheap (bulk) lane answer right now? A tiny
    text request per lane, so a run started after the daily free quota is used up fails in seconds with a
    clear message instead of after ten minutes of frame extraction. Skipped with PREFLIGHT=0."""
    if os.environ.get("PREFLIGHT") == "0":
        return
    bulk, verify = active_models(keys)
    usable, notes = 0, []
    for model in bulk:
        for key in keys:
            try:
                call_gemini("Reply with the single word OK.", [], model, key, timeout=30)
                usable += 1
            except GeminiError as exc:
                if exc.status == 429:
                    notes.append(f"{model}/{key[:6]}: {'daily quota used up' if exc.daily else 'rate-limited right now'}")
                elif exc.status in (403, 404):
                    notes.append(f"{model}/{key[:6]}: unavailable ({exc.status})")
                else:
                    usable += 1  # a transient failure says nothing about quota; let the run try
            except Exception:  # noqa: BLE001
                usable += 1
    print(f"[Preflight] {usable} of {len(bulk) * len(keys)} bulk lane(s) answered" + (": " + "; ".join(notes) if notes else ""))
    if bulk and usable == 0:
        print("[Preflight] ERROR: no bulk model can answer right now. If the lines above say the daily quota is "
              "used up, the free-tier quota resets at midnight Pacific time (about 07:00 UTC). Not starting.")
        raise SystemExit(2)


def run_gemini_video_ocr(frame_paths, prompt=VIDEO_IMPORT_PROMPT, merge_key=None,
                         merge=True, shared=False, strict=True):
    """Batches frames, rotates 5 models x N keys the same way the phone app
    does, and merges duplicate sightings across batches. `prompt` and
    `merge_key` are swapped out for the appraisal path; everything else
    (rotation, cooldowns, JSON salvage) is shared. Returns a list of item
    dicts matching whichever JSON schema the prompt asked for.

    merge=False returns every object the model produced, unmerged and in
    order — needed when the caller sends N frames and must get N answers back
    (identifying N different Pokemon), rather than a deduplicated set."""
    frame_mode = prompt is VIDEO_FRAME_PROMPT
    video_mode = frame_mode or prompt is VIDEO_IMPORT_PROMPT
    if merge_key is None:
        merge_key = _merge_key if merge else (lambda it: id(it))
    keys = get_gemini_keys()
    if not keys:
        raise RuntimeError(
            "No Gemini API key found. Set GEMINI_API_KEY_1 (and optionally "
            "GEMINI_API_KEY_2) as GitHub Actions secrets."
        )

    if not shared:
        print(f"[Gemini] Encoding {len(frame_paths)} frames as base64 JPEG...")
    encoded = [image_to_base64_jpeg(p) for p in frame_paths]

    sigs = [_frame_signature(p) for p in frame_paths]
    plan = plan_batches(sigs, [len(d) for d in encoded], MAX_FRAMES_PER_BATCH, BATCH_CHAR_BUDGET)
    batches = [[encoded[i] for i in grp] for grp in plan]
    batch_paths = [[frame_paths[i] for i in grp] for grp in plan]
    if not shared:
        print(f"[Gemini] {len(batches)} batch(es) of up to {MAX_FRAMES_PER_BATCH} frames each")

    t_start = time.time()
    bulk_models, verify_models, pool = _model_pool(keys, shared)
    workers = int(os.environ.get("GEMINI_WORKERS") or max(2, len(pool.alive("bulk")) * (4 if frame_mode else 2)))
    if not shared:
        print(f"[Gemini] bulk models: {bulk_models}; verify models: {verify_models}; "
              f"{len(keys)} key(s) -> {len(pool.lanes)} lanes, {workers} parallel requests")

    # Mega Level dots are drawn icons the model reads poorly; measure them
    # from pixels and hand the numbers over, per frame of this batch.
    notes = []
    gender_hint_log = []
    gender_reasons = []
    gender_infos = []
    for b_i, batch in enumerate(batches):
        note = f" (This is batch {b_i + 1} of {len(batches)} from the same recording.)" if len(batches) > 1 else ""
        if frame_mode:
            note += f" This batch has {len(batch)} frames, numbered 1 to {len(batch)}."
        hints = []
        if video_mode:
            for k, fp in enumerate(batch_paths[b_i], 1):
                try:
                    rows = detect_mega_dots(fp)
                except Exception:
                    rows = []
                if rows:
                    hints.append(f"frame {k}: " + ", ".join(f"{r['filled']} of {r['total']} dots filled" for r in rows))
        if video_mode:
            genders = []
            for k, fp in enumerate(batch_paths[b_i], 1):
                reason, dinfo = [], {}
                try:
                    g = detect_gender(fp, reason, dinfo)
                except Exception:
                    g = None
                    reason = ["error"]
                gender_reasons.append((reason[0] if reason else "measured", fp))
                if reason and len(gender_infos) < 12 and reason[0] in ("no_ink", "window", "bad_box"):
                    gender_infos.append((reason[0], os.path.basename(fp), dinfo))
                if g:
                    genders.append(f"frame {k}: {'Male' if g == 'M' else 'Female'}")
            gender_hint_log.append({"batch": b_i + 1, "hints": list(genders)})
            if genders:
                note += (" MEASURED gender (software, from the symbol beside the name): " + "; ".join(genders)
                         + ". Use these for the gender of the Pokemon on those frames instead of your own reading;"
                         " for other frames read it yourself, or null if the symbol is not visible.")
        if hints:
            note += (" MEASURED Mega Level dots (software, top row first; use these for dotsFilled of the matching "
                     "MEGA EVOLVE button, in the same top-to-bottom order, instead of your own reading): "
                     + "; ".join(hints) + ".")
        notes.append(note)

    def make_call(i, model, key, timeout=None):
        reply = call_gemini(prompt, batches[i], model, key, notes[i], timeout=timeout)
        arr = extract_json_array(reply)
        if arr is None:
            # Unparseable text is NOT a success: it is indistinguishable from a truncated or
            # garbled answer, so another lane gets the batch.
            raise GeminiError("unparseable output", status=-1)
        return arr

    results, answered = gemini_pool.run_batches(
        pool, range(len(batches)), make_call, "bulk", workers,
        max_attempts=len(pool.lanes) * 6, log=print, deadline=time.time() + BULK_BUDGET_S)
    for i in range(len(batches)):
        arr = results.get(i)
        if arr is None:
            print(f"[Gemini] batch {i + 1}/{len(batches)} exhausted all retries \u2014 skipping")
        else:
            print(f"[Gemini] batch {i + 1}/{len(batches)} -> {len(arr)} Pokemon (model={answered.get(i)})")

    # Batches no bulk lane could read (models retired or out of quota mid-run) go to the stronger tier.
    missing = [i for i in range(len(batches)) if results.get(i) is None]
    if missing and pool.alive("verify"):
        print(f"[Gemini] {len(missing)} batch(es) unread by the bulk tier; trying the verify tier")
        rres, rans = gemini_pool.run_batches(
            pool, missing, make_call, "verify", len(pool.alive("verify")),
            max_attempts=4, max_wait=60, log=print, deadline=time.time() + VERIFY_BUDGET_S)
        for i in missing:
            if rres.get(i) is not None:
                results[i], answered[i] = rres[i], rans.get(i)

    # Second opinion: the stronger models (about 20 requests a day each on the free tier) re-read
    # only the batches whose bulk answer looks unreliable or never arrived.
    if verify_models and prompt is VIDEO_IMPORT_PROMPT:
        known = lambda n: bool(find_pokemon_name(str(n)))
        suspects = sorted(
            ((gemini_pool.suspicion(results.get(i), known) if results.get(i) is not None else 99, i)
             for i in range(len(batches))), reverse=True)
        suspects = [i for score, i in suspects if score >= 3]
        lanes = pool.alive("verify")
        # The verify tier is a bonus, never a blocker: few batches, short calls, a hard time budget.
        suspects = suspects[: min(16, 6 * max(1, len(lanes)))]
        if suspects and lanes:
            print(f"[Gemini] {len(suspects)} suspect batch(es); re-reading with {sorted({l.model for l in lanes})}")
            vres, vans = gemini_pool.run_batches(
                pool, suspects, lambda i, m, k: make_call(i, m, k, timeout=60), "verify", len(lanes),
                max_attempts=3, max_wait=45, log=print, deadline=time.time() + VERIFY_BUDGET_S)
            swapped = 0
            for i in suspects:
                if gemini_pool.pick_replacement(results.get(i), vres.get(i), known):
                    results[i] = vres[i]
                    answered[i] = vans.get(i)
                    swapped += 1
            print(f"[Gemini] verification replaced {swapped} of {len(suspects)} suspect batch(es)")

    if video_mode:
        total_hints = sum(len(h["hints"]) for h in gender_hint_log)
        print(f"[Measure] gender symbol measured on {total_hints} of {len(frame_paths)} frames")
        for r, nm, di in gender_infos:
            print(f"[Measure] detector sample {r} {nm}: {di}")
        counts = Counter(r for r, _ in gender_reasons)
        print("[Measure] gender detector outcomes: " + ", ".join(f"{k}={v}" for k, v in sorted(counts.items())))
        try:  # a few downscaled frames so the detector can be tuned on what the pipeline really sees
            os.makedirs(os.path.join(DEBUG_DIR, "samples"), exist_ok=True)
            picks, seen_reason = [], Counter()
            for r, fp in gender_reasons:
                if r != "measured" and seen_reason[r] < 3:
                    seen_reason[r] += 1
                    picks.append((r, fp))
            for r, fp in picks[:10]:
                im = Image.open(fp).convert("RGB")
                im.thumbnail((540, 1200))
                im.save(os.path.join(DEBUG_DIR, "samples", f"{r}_{os.path.basename(fp).replace('.png', '')}.jpg"), quality=72)
        except Exception as exc:
            print(f"[Measure] could not save sample frames: {exc}")
        try:
            os.makedirs(DEBUG_DIR, exist_ok=True)
            dump = [{"batch": i + 1, "frames": [os.path.basename(f) for f in batch_paths[i]],
                     "gender_hints": (gender_hint_log[i]["hints"] if i < len(gender_hint_log) else []),
                     "model": answered.get(i), "items": results.get(i)} for i in range(len(batches))]
            with open(os.path.join(DEBUG_DIR, "raw_batches.json"), "w") as fh:
                json.dump(dump, fh, indent=1)
        except Exception as exc:  # diagnostics must never break an import
            print(f"[Measure] could not write the raw-batch dump: {exc}")
    unread = [i for i in range(len(batches)) if results.get(i) is None]
    if strict and len(unread) > 0.3 * len(batches):
        print(f"[Gemini] ERROR: {len(unread)} of {len(batches)} batches could not be read "
              "(models overloaded or out of quota). Refusing to write a partial import; re-run later.")
        for row in pool.summary():
            print("   " + row)
        raise SystemExit(1)
    collected = []
    if frame_mode:
        seq = []
        offset = 0
        for i in range(len(batches)):
            size = len(batches[i])
            for pos, obj in enumerate(results.get(i) or [], 1):
                if not isinstance(obj, dict):
                    continue
                f = obj.get("frame")
                f = f if isinstance(f, int) and 1 <= f <= size else min(pos, size)
                seq.append((offset + f, obj))
            offset += size
        clean_video_items([o for _, o in seq])
        collected = merge_frames(seq)
        print(f"[Frames] {len(seq)} per-frame readings grouped into {len(collected)} Pokemon")
    else:
        for i in range(len(batches)):
            collected.extend(results.get(i) or [])
        if video_mode:
            clean_video_items(collected)

    if not shared:
        print(f"[Gemini] finished in {(time.time() - t_start) / 60:.1f} min. Lanes:")
        for row in pool.summary():
            print("   " + row)

    # Merge duplicate sightings across batches (same name + CP), same rule as
    # the client: keep the first sighting, backfill any nulls from later ones.
    merged = merge_duplicate_sightings(collected, merge_key)
    if video_mode:
        merged, folded = absorb_cpless(merged)
        if folded:
            print(f"[Clean] folded {folded} CP-less sighting(s) into the same Pokemon read with a CP")
        merged, sparse = drop_sparse(merged)
        if sparse:
            print(f"[Clean] dropped {len(sparse)} sparse sighting(s) with no CP/HP/candy: {', '.join(map(str, sparse))}")
        sus = flag_size_suspect(merged)
        if sus:
            print(f"[Clean] {sus} record(s) with a weight/height implausible for the species flagged sizeSuspect")
    print(f"[Gemini] {len(collected)} raw sightings merged into {len(merged)} unique Pokemon")
    return merged


# ---- Grid check (--grid): the game's Pokemon list in grid view, read as {name, cp} per tile ---------------------------------------
# The app's "Check against the game" (gridRun in Scout Dashboard.dc.html) reads a recording of the list in the browser; a long
# recording is too much for a phone, so the same read runs here. The prompt is the app's word for word (a test keeps them equal) and
# so is the shape of a frame's reading, so the app feeds the file's frames straight into its own merge and reconcile.
GRID_OUT = "data/grid_import.json"
GRID_PER_CALL = 4  # frames per request, as in the app
# A scroll through the grid is a repeating pattern of tiles, so a coarse thumbnail of two screens many rows apart looks almost the same:
# the appraisal-video settings (24 px, 4.0) collapsed a 6 minute recording (730 frames) to 9 and 1169 of 1253 tiles were never read.
# The grid keeps frames unless they are near-identical (a finer thumbnail and a small threshold: only a paused screen matches), and
# thins to at most GRID_MAX_FRAMES evenly so the number of requests stays bounded.
GRID_DEDUPE_THRESHOLD = 0.6
GRID_DEDUPE_SIZE = 48
GRID_MAX_FRAMES = 700


def _edit_distance(a, b, limit=2):
    """Levenshtein distance, giving up (returning limit + 1) once it is certain to exceed `limit`."""
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        if min(cur) > limit:
            return limit + 1
        prev = cur
    return prev[-1]


def vote_grid_readings(readings, weights=None):
    """Outvote one-off misreads. A tile stays on screen for several frames, so a real name + CP shows up in more than one; a misread
    (one wrong letter in the name, one wrong digit in the CP) shows up once. A tile seen in exactly one frame is changed to a near
    variant (the same CP and a name one edit away, or the same name and a CP one edit away) that was seen in at least two frames and
    at least twice as often. Returns (readings, number of tiles corrected); the input is not modified."""
    seen = {}
    for ri, r in enumerate(readings):
        if r is None:
            continue
        for k in {(t["name"].lower(), t["cp"]) for t in r["n"]}:
            seen[k] = seen.get(k, 0) + (1 if weights is None else weights[ri])
    fix = {}
    strong = [(k, c) for k, c in seen.items() if c >= 2]
    for k, c in seen.items():
        if (c != 1) if weights is None else (c > 1.0 + 1e-9):   # weighted: a tile no sharp read confirmed twice is "seen once"
            continue
        name, cp = k
        best = None
        for (n2, cp2), c2 in strong:
            if c2 < 2 * c:
                continue
            if cp2 == cp and n2 != name and name and _edit_distance(name, n2, 1) <= 1:
                pass
            elif n2 == name and cp is not None and cp2 is not None and cp != cp2 and _edit_distance(str(cp), str(cp2), 1) <= 1:
                pass
            else:
                continue
            if best is None or c2 > best[1]:
                best = ((n2, cp2), c2)
        if best:
            fix[k] = best[0]
    if not fix:
        return readings, 0
    names = {}   # the original capitalisation of each winning name
    for r in readings:
        if r is not None:
            for t in r["n"]:
                names.setdefault(t["name"].lower(), t["name"])
    out, changed = [], 0
    for r in readings:
        if r is None:
            out.append(None)
            continue
        n = []
        for t in r["n"]:
            k = (t["name"].lower(), t["cp"])
            if k in fix:
                n2, cp2 = fix[k]
                n.append({"name": names.get(n2, n2), "cp": cp2})
                changed += 1
            else:
                n.append(t)
        out.append({"n": n, "head": r["head"]})
    return out, changed


GRID_STILL_DIFF = 0.7        # mean grey difference (0-255, 32 px thumbnails) between consecutive frames below which the screen has stopped moving
GRID_MIN_SETTLED_RUNS = 15   # fewer stops than this and the recording is a continuous scroll: every frame is used as before


def _still_runs(frames, signature, distance, still, min_len=2):
    """Runs of consecutive frames whose signatures differ by at most `still` (each run of at least `min_len` frames), in recording order.
    The one stillness walk behind both the grid's whole-frame test and the appraisal's region test."""
    runs, cur = [], [frames[0]] if frames else []
    prev = signature(frames[0]) if frames else None
    for f in frames[1:]:
        sig = signature(f)
        if distance(sig, prev) <= still:
            cur.append(f)
        else:
            if len(cur) >= min_len:
                runs.append(cur)
            cur = [f]
        prev = sig
    if len(cur) >= min_len:
        runs.append(cur)
    return runs


def settled_runs(frames, still=GRID_STILL_DIFF, size=32):
    """Runs of consecutive frames in which the screen is not moving (each of at least two frames), in recording order."""
    return _still_runs(frames, lambda f: _frame_signature(f, size),
                       lambda a, b: sum(abs(x - y) for x, y in zip(a, b)) / len(a), still)


def pick_settled_frames(frames, min_runs=GRID_MIN_SETTLED_RUNS):
    """For a recording that stops after each swipe: the sharpest frame of every stop (frames of one stop show the same screen, so one read
    is enough; the votes come from the overlap between screens). An empty list when the recording has fewer than `min_runs` stops."""
    runs = settled_runs(frames)
    if len(runs) < min_runs:
        return []
    return [max(run, key=lambda f: (_sharpness(f), run.index(f))) for run in runs]


def _same_name(a, b):
    a, b = a.lower(), b.lower()
    return a == b or (len(a) > 3 and _edit_distance(a, b, 1) <= 1)


GRID_COLS = 3   # tiles per row of the list in grid view


def _drop_cross_row(tracks, cols=GRID_COLS):
    """The known misread pairs a name with the CP of the row BELOW it. A tile is dropped only when all of this holds: its own CP reads
    disagree across frames, the CP it ended up with is the CP of the tile `cols` places on (whose own reads all agree), and the name
    is a different one. Agreeing reads, or a differing CP that was only read once and not outvoted, never drop anything.
    tracks: [{"names": [], "cps": []}]; returns (kept tracks, number dropped)."""
    def winner(t):
        vals = [v for v in t["cps"] if v is not None]
        if not vals:
            return None
        c = {}
        for v in vals:
            c[v] = c.get(v, 0) + 1
        return max(c, key=lambda v: (c[v], len(vals) - vals[::-1].index(v)))

    drop = set()
    for i, t in enumerate(tracks):
        if i + cols >= len(tracks):
            break
        vals = {v for v in t["cps"] if v is not None}
        below = tracks[i + cols]
        bvals = {v for v in below["cps"] if v is not None}
        w = winner(t)
        if len(vals) < 2 or w is None or len(bvals) != 1 or w not in bvals:
            continue
        if any(_same_name(n, m) for n in t["names"] for m in below["names"]):
            continue
        drop.add(i)
    return [t for i, t in enumerate(tracks) if i not in drop], len(drop)


def _lcs_join(cur, f, window=60, w=None):
    """Line the tiles of frame `f` up with the end of `cur` by an alignment that allows a tile missing on either side (a tile the model did not
    report, or cut at an edge, shifts every later tile by one; the position-by-position comparison of assemble_grid cannot follow that). Returns
    (the new `cur` (tracks {"names", "cps"}), the number of tiles that matched) or None when too few names match. Matched tiles collect the readings; a tile only one side has
    is kept (an inserted tile restores what an earlier frame missed)."""
    base = max(0, len(cur) - window)
    tail = cur[base:]
    n, m = len(tail), len(f)
    if n < 3 or m < 3:
        return None
    # one tile is the same in both when the name matches (a misread letter is tolerated) or the CP matches (a misread name does not matter)
    eq = [[_same_name(tail[i]["names"][-1], f[j]["name"]) or any(_same_name(x, f[j]["name"]) for x in tail[i]["names"])
           or (f[j]["cp"] is not None and f[j]["cp"] in tail[i]["cps"]) for j in range(m)] for i in range(n)]
    L = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            L[i][j] = L[i + 1][j + 1] + 1 if eq[i][j] else max(L[i + 1][j], L[i][j + 1])
    pairs, i, j = [], 0, 0
    while i < n and j < m:
        if eq[i][j]:
            pairs.append((i, j)); i += 1; j += 1
        elif L[i + 1][j] >= L[i][j + 1]:
            i += 1
        else:
            j += 1
    if len(pairs) < 3:
        return None
    span_c = pairs[-1][0] - pairs[0][0] + 1
    span_f = pairs[-1][1] + 1
    if len(pairs) < max(3, -(-min(span_c, span_f) * 6 // 10)):
        return None
    if pairs[-1][0] < n - max(3, m - pairs[-1][1]):    # f must run on past the end of cur (or end with it), not sit in the middle of it
        if pairs[-1][1] < m - 3:
            return None

    def add(t, g):
        t["names"].append(g["name"])
        t["cps"].append(g["cp"])
        if w is not None:
            t["ws"].append(w)

    def fresh(g):
        t = {"names": [g["name"]], "cps": [g["cp"]]}
        if w is not None:
            t["ws"] = [w]
        return t

    new = list(cur[:base + pairs[0][0]])
    for g in f[:pairs[0][1]]:   # f tiles before the first match: ones cur missed
        new.append(fresh(g))
    for k, (ci, fj) in enumerate(pairs):
        add(tail[ci], f[fj])
        new.append(tail[ci])
        nc, nf = (pairs[k + 1] if k + 1 < len(pairs) else (n, m))
        cu, fu = list(range(ci + 1, nc)), list(range(fj + 1, nf))
        if k + 1 == len(pairs):   # after the last match: the rest of cur is paired position by position with the rest of f, f's extra tiles are new
            for x in range(max(len(cu), len(fu))):
                if x < len(cu) and x < len(fu):
                    add(tail[cu[x]], f[fu[x]]); new.append(tail[cu[x]])
                elif x < len(cu):
                    new.append(tail[cu[x]])
                else:
                    new.append(fresh(f[fu[x]]))
        else:
            pc = min(len(cu), len(fu)) if len(cu) == len(fu) else 0   # same number on both sides: substitutions (misreads)
            for x in range(len(cu)):
                if pc:
                    add(tail[cu[x]], f[fu[x]])
                new.append(tail[cu[x]])
            if not pc:
                for x in fu:
                    new.append(fresh(f[x]))
    return new, len(pairs)


def assemble_grid(readings, window=60, indexes=None, tolerate_drops=False, weights=None):
    """One ordered list of tiles from the frames' readings. Neighbouring frames show the same tiles, so each frame is lined up with the end of
    the list by its NAMES (a misread CP does not stop it), the tiles it repeats are not added again, and every tile keeps all of its readings:
    its name and CP are the ones read most often. A frame that cannot be lined up starts a new segment (a real gap in the recording).
    Returns (readings, stats): one reading per segment, {"n": tiles, "head": the last header seen}.
    tolerate_drops (default off, the old behaviour): a frame that does not line up position by position gets a second try with an alignment
    that allows a tile missing on either side (_lcs_join).
    weights (optional, one per reading, default off): the weight of each reading's votes for a tile's name and CP, e.g. 1 for a sharp frame of
    a stop and 0.2 for a frame in motion, so blurred reads add tiles no sharp frame showed but never outvote a sharp read; a tile that only
    low-weight reads support and that repeats its neighbour (same CP or a near name within two cells) is dropped.
    indexes (optional, one recording position per reading): stats["breaks"] then lists (position of the last frame of a segment, position of
    the first frame of the next) for every break; without it the stats keep their old shape."""
    segs, cur, head = [], [], None   # cur: tracks {"names": [], "cps": []}
    aligned = unaligned = 0
    breaks, last_pos = [], None

    def start(f, w=None):
        if w is None:
            return [{"names": [t["name"]], "cps": [t["cp"]]} for t in f]
        return [{"names": [t["name"]], "cps": [t["cp"]], "ws": [w]} for t in f]

    for ri, r in enumerate(readings):
        if r is None or not r["n"]:
            continue
        f = r["n"]
        pos = indexes[ri] if indexes is not None else None
        w = weights[ri] if weights is not None else None
        if r.get("head"):
            head = r["head"]
        if not cur:
            cur = start(f, w)
            last_pos = pos
            continue
        best = None
        for s0 in range(max(0, len(cur) - window), len(cur)):
            ov = min(len(cur) - s0, len(f))
            if ov < 3:
                continue
            names = sum(1 for i in range(ov) if _same_name(cur[s0 + i]["names"][-1], f[i]["name"]) or any(_same_name(n, f[i]["name"]) for n in cur[s0 + i]["names"]))
            cps = sum(1 for i in range(ov) if f[i]["cp"] is not None and f[i]["cp"] in cur[s0 + i]["cps"])
            if names >= max(3, -(-ov * 6 // 10)):
                score = (names + 0.5 * cps, ov)
                if best is None or score > best[0]:
                    best = (score, s0, ov, names)
        if tolerate_drops and (best is None or best[3] < len(f)):
            # a frame that lost a tile also lines up position by position when most of the names still agree, but every tile after the lost one
            # then lands on its neighbour; the alignment is used when it matches more tiles than that
            joined = _lcs_join(cur, f, window, w)
            if joined is not None and (best is None or joined[1] > best[3]):
                cur = joined[0]
                aligned += 1
                last_pos = pos
                continue
        if best is None:
            segs.append((cur, head))
            cur = start(f, w)
            unaligned += 1
            breaks.append((last_pos, pos))
            last_pos = pos
            continue
        _, s0, ov, _n = best
        for i in range(ov):
            cur[s0 + i]["names"].append(f[i]["name"])
            cur[s0 + i]["cps"].append(f[i]["cp"])
            if w is not None:
                cur[s0 + i]["ws"].append(w)
        cur.extend(start(f[ov:], w))
        aligned += 1
        last_pos = pos
    if cur:
        segs.append((cur, head))

    def most(vals, ws=None):
        pairs = [(v, 1.0 if ws is None else ws[k]) for k, v in enumerate(vals) if v is not None and v != ""]
        if not pairs:
            return None
        vals = [v for v, _ in pairs]
        c = {}
        for v, x in pairs:
            c[v] = c.get(v, 0) + x
        return max(c, key=lambda v: (c[v], len(vals) - vals[::-1].index(v)))   # most (weighted) readings; a tie goes to the later one

    def weak_dupes(seg):
        """Tiles that only low-weight reads support and that repeat a neighbour (same CP, or a near name) are the same tile misread: dropped."""
        keep = []
        for k, t in enumerate(seg):
            if sum(t["ws"]) < 1.0:
                nm, cp = most(t["names"], t["ws"]) or "", most(t["cps"], t["ws"])
                near = [seg[x] for x in range(max(0, k - 2), min(len(seg), k + 3)) if x != k]
                if any((cp is not None and most(u["cps"], u["ws"]) == cp) or (nm and _same_name(nm, most(u["names"], u["ws"]) or "")) for u in near):
                    continue
            keep.append(t)
        return keep

    cross = 0
    kept_segs = []
    for seg, h in segs:
        if weights is not None:
            seg = weak_dupes(seg)
        seg, n_drop = _drop_cross_row(seg)
        cross += n_drop
        kept_segs.append((seg, h))
    out = [{"n": [{"name": most(t["names"], t.get("ws")) or "", "cp": most(t["cps"], t.get("ws"))} for t in seg], "head": h} for seg, h in kept_segs]
    stats = {"tiles": sum(len(o["n"]) for o in out), "segments": len(out), "aligned": aligned, "unaligned": unaligned}
    if cross:
        stats["cross_row_dropped"] = cross   # only present when something was dropped, so the stats of a clean read keep their shape
    if indexes is not None:
        stats["breaks"] = breaks
    return out, stats


GRID_FILL_PER_BREAK = 6   # moving frames read at each break, at most


def pick_fill_frames(all_frames, a, b, limit=GRID_FILL_PER_BREAK):
    """Positions strictly between a and b in the recording whose frames are read to fill a break: all of them when there are `limit` or fewer,
    otherwise the span is cut into `limit` equal parts and the sharpest frame of each part is taken (so they are spread evenly across the swipe
    and none is a blurred one when a sharper neighbour exists). In recording order."""
    span = list(range(a + 1, b))
    if len(span) <= limit:
        return span
    out = []
    for k in range(limit):
        part = span[k * len(span) // limit:(k + 1) * len(span) // limit]
        out.append(max(part, key=lambda i: (_sharpness(all_frames[i], 32), i)))
    return out


def assemble_with_gap_fill(readings, settled_idx, all_frames, reader=None):
    """assemble_grid over the settled readings, then one extra read of moving frames at every break (rows that scrolled past between two stops
    are on no settled frame). The fill readings go in at their recording position and the list is lined up again; the new result is kept only
    when it closes a break or adds tiles. Returns (readings, stats); stats["gap_fill"] is present only when there was a break."""
    out, st = assemble_grid(readings, indexes=settled_idx)
    if not st["breaks"]:
        return out, st
    reader = reader or run_grid_ocr
    pos = []
    for a, b in st["breaks"]:
        for i in pick_fill_frames(all_frames, a, b):
            if i not in pos:
                pos.append(i)
    fill = {"breaks": len(st["breaks"]), "frames_read": len(pos), "breaks_closed": 0}
    try:
        got = reader([all_frames[i] for i in pos]) if pos else []
    except Exception as ex:
        print(f"[Grid] gap fill read failed ({ex}); keeping the first assembly")
        got = []
    if len(got) == len(pos) and any(g is not None for g in got):
        voted, _ = vote_grid_readings(list(readings) + list(got))
        merged = sorted(zip(list(settled_idx) + pos, list(readings) + voted[len(readings):]), key=lambda pr: pr[0])
        out2, st2 = assemble_grid([r for _, r in merged], indexes=[p for p, _ in merged])
        closed = len(st["breaks"]) - len(st2["breaks"])
        if closed > 0 or st2["tiles"] > st["tiles"]:
            out, st = out2, st2
            fill["breaks_closed"] = max(0, closed)
    st["gap_fill"] = fill
    print(f"[Grid] gap fill: {fill['breaks']} breaks, {fill['frames_read']} frames read, {fill['breaks_closed']} closed")
    return out, st


# ---- Scroll tracking (grid path): measure how far the list moved between frames, then read the frames that cover every row ----------
# The user swipes about a screen per swipe, so the stops overlap by less than a tile row and the tiles at the seam are cut off on both
# screens. The offset of every frame along the list is measured from the pixels (cross-correlation of the rows, chained), a frame is then
# chosen for every stretch of the list so that each position is inside the clean window (grid body minus half a tile row at top and
# bottom) of at least one chosen frame, and consecutive chosen frames overlap by a tile row so assemble_grid can line them up.
GRID_TRACK_FPS = 30
GRID_TRACK_WIDTH = 200       # px; the pixel constants below are for this width
GRID_ROW_PITCH = 72          # px between tile rows at 200 px width
GRID_BODY_TOP, GRID_BODY_BOT = 0.18, 0.92   # the grid body as a fraction of the frame height
GRID_TRACK_MIN_NCC = 0.35    # a frame whose rows correlate less than this with the last tracked frame is not trusted
GRID_TRACK_MAX_BAD_RUN = 12  # consecutive untracked frames (0.4 s at 30 fps) after which the chain is considered lost
GRID_TRACK_MIN_GOOD = 0.8    # fraction of frames that must be tracked
GRID_PLAN_STEP_ROWS = 1.25
GRID_PLAN_TOL = 15           # px
GRID_PLAN_MAX_SPEED = 30     # px per tracked frame; faster frames are motion blurred


def track_scroll_offsets(gray_frames, top=GRID_BODY_TOP, bot=GRID_BODY_BOT, min_ncc=GRID_TRACK_MIN_NCC):
    """Vertical scroll offset of every frame relative to the first (px, content moving up = positive), from a sequence of 2-D grayscale arrays
    of the same size (an iterable, read once). Each frame is matched with the last frame that matched (rows of the grid body, summed over the
    columns, FFT cross-correlation normalised by the overlap, then a correlation check); a frame that does not match (blurred, a transition)
    gets no offset. Returns {"ok", "offsets" (None for an untracked frame), "speeds" (px per frame, None when untracked), "ncc", "height",
    "body", "reason"}; ok is False (and the caller keeps the old pipeline) when the chain is lost or too few frames matched.
    Returns None when there are fewer than 2 frames or numpy is not installed."""
    try:
        import numpy as np
    except ImportError:
        return None
    offsets, speeds, nccs = [], [], []
    ref = None   # (frame index, rows, fft)
    ref_off, bad_run, lost, n = 0.0, 0, False, 0
    N = H = maxs = r0 = height = None
    for g in gray_frames:
        a = np.asarray(g, dtype=np.float32)
        if a.ndim != 2:
            return None
        if N is None:
            height = a.shape[0]
            r0, r1 = int(height * top), int(height * bot)
            H = r1 - r0
            N = 1 << int(np.ceil(np.log2(max(2, 2 * H))))
            maxs = int(H * 0.9)
        rows = a[r0:r0 + H]
        rows = rows - rows.mean()
        fa = np.fft.rfft(rows, N, axis=0)
        i = n
        n += 1
        if ref is None:
            offsets.append(0.0); speeds.append(0.0); nccs.append(1.0)
            ref = (i, rows, fa)
            continue
        c = np.fft.irfft((ref[2] * np.conj(fa)).sum(axis=1), N)   # c[s]: ref[y + s] against this[y]
        ss = np.arange(-maxs, maxs + 1)
        ov = H - np.abs(ss)
        valid = ov >= 30
        score = np.full(ss.shape, -np.inf)
        score[valid] = c[ss[valid] % N] / ov[valid]
        s = int(ss[int(np.argmax(score))])
        if s >= 0:
            x, y = ref[1][s:], rows[:H - s]
        else:
            x, y = ref[1][:H + s], rows[-s:]
        dx, dy = float(np.sqrt((x * x).sum())), float(np.sqrt((y * y).sum()))
        ncc = float((x * y).sum() / (dx * dy)) if dx > 1e-6 and dy > 1e-6 else 0.0
        if ncc >= min_ncc:
            ref_off += s
            offsets.append(ref_off); speeds.append(abs(s) / (i - ref[0])); nccs.append(ncc)
            ref = (i, rows, fa)
            bad_run = 0
        else:
            offsets.append(None); speeds.append(None); nccs.append(ncc)
            bad_run += 1
            if bad_run > GRID_TRACK_MAX_BAD_RUN:
                lost = True
    if n < 2:
        return None
    good = sum(1 for o in offsets if o is not None)
    reason = ""
    if lost:
        reason = "lost track of the scroll for more than %d frames in a row" % GRID_TRACK_MAX_BAD_RUN
    elif good < GRID_TRACK_MIN_GOOD * n:
        reason = "only %d of %d frames could be tracked" % (good, n)
    return {"ok": not reason, "offsets": offsets, "speeds": speeds, "ncc": nccs, "height": height, "body": H, "reason": reason}


def plan_grid_frames(offsets, speeds, body, pitch=GRID_ROW_PITCH, fps=GRID_TRACK_FPS, step_rows=GRID_PLAN_STEP_ROWS,
                     tol=GRID_PLAN_TOL, max_speed=GRID_PLAN_MAX_SPEED):
    """Which frames to read. offsets/speeds: per frame from track_scroll_offsets (None = untracked); body: height of the grid body (px);
    pitch: px between tile rows. Walks the list from the top: the next frame is the lowest-speed one near `step_rows` rows further on (+-tol px),
    never further than body - pitch (so the two screens share at least a tile row and the clean windows touch). A frame is a candidate when its
    speed is <= max_speed. Positions no candidate can cover cleanly are returned as gaps (px along the list).
    Returns {"frames": [index], "times": [seconds], "gaps": [(start_px, end_px)], "uncovered_rows", "required_px", "covered_px"}."""
    half = pitch / 2.0
    win = body - pitch      # largest step between chosen frames: the clean windows touch and the screens share >= 1 row
    step = step_rows * pitch
    pts = [(o, s if s is not None else 0.0, i) for i, (o, s) in enumerate(zip(offsets, speeds)) if o is not None]
    out = {"frames": [], "times": [], "gaps": [], "uncovered_rows": 0.0, "required_px": 0.0, "covered_px": 0.0}
    if not pts or win <= 0:
        return out
    lo = min(p[0] for p in pts) + half
    hi = max(p[0] for p in pts) + body - half
    cand = sorted((p for p in pts if p[1] <= max_speed), key=lambda p: (p[0], p[1], p[2]))
    gaps, chosen = [], []

    def lowest(items, target):
        return min(items, key=lambda p: (round(p[1], 1), abs(p[0] - target), p[2]))

    if cand:
        o0 = cand[0][0]
        first = lowest([p for p in cand if p[0] <= o0 + tol], o0)
        if first[0] + half > lo + 1e-6:
            gaps.append((lo, first[0] + half))
        chosen.append(first)
        while True:
            prev = chosen[-1]
            if prev[0] + body - half >= hi - 1e-6:
                break
            feas = [p for p in cand if prev[0] + 1 < p[0] <= prev[0] + win]
            nxt = None
            if feas:
                target = prev[0] + step
                near = [p for p in feas if abs(p[0] - target) <= tol]
                far = [p for p in feas if p[0] >= target - tol]
                if near:
                    nxt = lowest(near, target)
                elif far:
                    nxt = lowest(far, target)
                else:
                    nxt = max(feas, key=lambda p: (p[0], -p[1]))
            if nxt is None:
                later = [p for p in cand if p[0] > prev[0] + win]
                if not later:
                    gaps.append((prev[0] + body - half, hi))
                    break
                o1 = later[0][0]
                nxt = lowest([p for p in later if p[0] <= o1 + tol], o1)
                gaps.append((prev[0] + body - half, nxt[0] + half))
            chosen.append(nxt)
    else:
        gaps.append((lo, hi))
    gaps = [(a, b) for a, b in gaps if b - a > 1e-6]
    out["frames"] = [p[2] for p in chosen]
    out["offsets"] = [p[0] for p in chosen]
    out["times"] = [p[2] / float(fps) for p in chosen]
    out["gaps"] = gaps
    out["required_px"] = max(0.0, hi - lo)
    out["covered_px"] = max(0.0, out["required_px"] - sum(b - a for a, b in gaps))
    out["uncovered_rows"] = round(sum(b - a for a, b in gaps) / pitch, 2)
    return out


def extract_planned_frames(video, outdir, indexes, fps=GRID_TRACK_FPS):
    """The frames `indexes` of the fps-sampled recording (the same sampling the tracking pass used) at the grid's usual full-size scale, in
    one ffmpeg pass. Returns their paths in the order of `indexes`, or None when ffmpeg did not produce exactly those frames."""
    outdir = Path(outdir)
    outdir.mkdir(parents=True, exist_ok=True)
    order = sorted(set(indexes))
    scale = "scale=1080:-1:out_range=full"
    if any(t in HDR_TRANSFERS for t in _probe_colour(video)):
        scale = f"{TONEMAP_CHAIN_1080},{scale}"
    sel = "+".join("eq(n\\,%d)" % i for i in order)
    script = outdir / "select.txt"
    script.write_text(f"fps={fps},select='{sel}',{scale}")
    cmd = ["ffmpeg", "-y", "-i", str(video), "-filter_script:v", str(script), "-vsync", "vfr", str(outdir / "frame_%04d.png")]
    r = subprocess.run(cmd, capture_output=True, text=True)
    files = sorted(outdir.glob("frame_*.png"))
    if r.returncode != 0 or len(files) != len(order):
        print(f"[Grid] could not extract the planned frames ({len(files)} of {len(order)}): {_ffmpeg_reason(r.stderr)}")
        return None
    by_idx = dict(zip(order, files))
    return [by_idx[i] for i in indexes]


def track_grid_video(video, tmpdir):
    """Tracking pass of the grid import: 30 fps, 200 px wide grayscale frames in a temp dir, then track_scroll_offsets over them.
    Returns (tracking, plan), or None when tracking is not usable (the caller keeps the old pipeline)."""
    try:
        import numpy as np
    except ImportError:
        print("[Grid] numpy is not installed: scroll tracking skipped")
        return None
    gdir = Path(tmpdir) / "track"
    gdir.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-y", "-i", str(video), "-vf", f"fps={GRID_TRACK_FPS},scale={GRID_TRACK_WIDTH}:-2,format=gray", str(gdir / "g_%05d.png")]
    r = subprocess.run(cmd, capture_output=True, text=True)
    files = sorted(gdir.glob("g_*.png"))
    if r.returncode != 0 or len(files) < 2:
        print(f"[Grid] tracking pass failed: {_ffmpeg_reason(r.stderr)}")
        return None

    def gen():
        for f in files:
            with Image.open(f) as im:
                yield np.asarray(im.convert("L"), dtype=np.float32)

    tr = track_scroll_offsets(gen())
    if not tr or not tr["ok"]:
        print(f"[Grid] scroll tracking not usable ({tr['reason'] if tr else 'no result'}): using the stop-based selection")
        return None
    plan = plan_grid_frames(tr["offsets"], tr["speeds"], tr["body"])
    if not plan["frames"]:
        return None
    for f in files:
        f.unlink()
    return tr, plan


GRID_COLS = 3


def assemble_tracked(readings, offsets, body, pitch=GRID_ROW_PITCH, cols=GRID_COLS):
    """One ordered list of tiles from the readings of the planned frames, placed by the MEASURED scroll offsets instead of by name matching.
    readings: one per frame (None = unread), {"n": tiles in reading order, "head"}; offsets: the tracked offset (px) of each frame, any order is
    fine; body: height of the grid body (px); pitch: px between tile rows. Every frame shows the whole rows inside its body, so the row of its
    first tile follows from the offsets of the frames before it (the offset difference over the pitch); names only decide a +-1 row doubt (the
    row phase is not known and the measured offsets are a few percent off) and vote on each cell. A misread, blank or cut tile therefore changes
    the votes of one cell and cannot open a break. Frames are placed in scroll order; the tiles of a cell are voted over all frames that show it.
    Cells that no frame shows stay out and split the result into segments (reported in stats["gaps"] as (first cell, last cell)).
    Returns (readings, stats) in the shape of assemble_grid: one reading per segment {"n": tiles, "head": last header seen}."""
    items = sorted(((o, i) for i, o in enumerate(offsets) if o is not None and i < len(readings) and readings[i] and readings[i]["n"]))
    head = None
    rows_h = body / float(pitch)

    def consensus(votes):
        out = {}
        for c, v in votes.items():
            cnt = {}
            for n in v["names"]:
                if n:
                    cnt[n.lower()] = cnt.get(n.lower(), 0) + 1
            if cnt:
                out[c] = max(cnt, key=lambda k: cnt[k])
        return out

    def place(ref):
        """One placing pass; `ref` (cell -> consensus name of an earlier pass) is looked at before the frames placed so far, so a tile lost
        in territory no earlier frame had shown can still be placed against what the later frames showed."""
        votes = {}
        ft = prev_off = None
        shifts = 0
        for o, i in items:
            r = readings[i]
            tiles = r["n"]
            ft = 0.0 if ft is None else ft + (o - prev_off) / float(pitch)
            prev_off = o
            first = int(-(-(ft - 0.05) // 1))                 # first row whose top is inside the frame
            default = first * cols

            def best_of(cell):
                if cell in ref:
                    return ref[cell]
                v = votes.get(cell)
                if not v:
                    return None
                cnt = {}
                for n in v["names"]:
                    cnt[n.lower()] = cnt.get(n.lower(), 0) + 1
                return max(cnt, key=lambda k: cnt[k])

            m = max(1, int(ft + rows_h + 1e-6) - first)   # rows fully inside the frame by the geometry
            best = None
            for r0 in (first, first - 1, first + 1):
                for m2 in (m, m - 1, m + 1):
                    if m2 < 1 or cols * m2 < len(tiles):
                        continue
                    L = cols * m2
                    pen = 0.5 * abs(r0 - first) + 0.5 * abs(m2 - m)
                    cells = [best_of(r0 * cols + j) for j in range(L)]
                    # f[k][j]: best score placing the first k tiles in the first j cells (a cell that no tile takes is a lost tile)
                    NEG = -1e9
                    f = [[NEG] * (L + 1) for _ in range(len(tiles) + 1)]
                    f[0][0] = 0.0
                    for j in range(1, L + 1):
                        for k in range(0, min(j, len(tiles)) + 1):
                            v = f[k][j - 1] - 0.35 if f[k][j - 1] > NEG else NEG
                            if k and f[k - 1][j - 1] > NEG:
                                b = cells[j - 1]
                                nm = tiles[k - 1]["name"]
                                g = 0.0 if (b is None or not nm) else (1.0 if _same_name(b, nm) else -0.15)
                                if f[k - 1][j - 1] + g > v + 1e-9:   # a tie keeps the lost tile at the end
                                    v = f[k - 1][j - 1] + g
                            f[k][j] = v
                    sc = f[len(tiles)][L] - pen
                    if best is None or sc > best[0] + 1e-9:
                        best = (sc, r0, L, cells)
            if best is None:   # more tiles than any layout holds: left-aligned from the geometry
                place_at = [default + k for k in range(len(tiles))]
            else:
                _, r0, L, cells = best
                if r0 != first:
                    shifts += 1
                # the rows the frame was read as (first row r0, m2 rows) bound where its top edge is: row r0 starts inside the frame, row r0 - 1
                # does not, the last row ends inside it and the next one does not; keep the fractional position inside those bounds
                lo_b = max(r0 - 1 + 0.02, r0 + (L // cols) - rows_h)
                hi_b = min(float(r0), r0 + (L // cols) + 1 - rows_h - 0.02)
                if lo_b <= hi_b:
                    ft = min(max(ft, lo_b), hi_b)
                else:
                    ft = min(max(ft, r0 - 1 + 0.02), float(r0))
                # backtrack the same table for the cells of `best`
                place_at, k, j = [None] * len(tiles), len(tiles), L
                f = [[-1e9] * (L + 1) for _ in range(len(tiles) + 1)]
                f[0][0] = 0.0
                for jj in range(1, L + 1):
                    for kk in range(0, min(jj, len(tiles)) + 1):
                        v = f[kk][jj - 1] - 0.35 if f[kk][jj - 1] > -1e9 else -1e9
                        if kk and f[kk - 1][jj - 1] > -1e9:
                            b = cells[jj - 1]
                            nm = tiles[kk - 1]["name"]
                            g = 0.0 if (b is None or not nm) else (1.0 if _same_name(b, nm) else -0.15)
                            if f[kk - 1][jj - 1] + g > v + 1e-9:
                                v = f[kk - 1][jj - 1] + g
                        f[kk][jj] = v
                while j > 0 and k > 0:
                    b = cells[j - 1]
                    nm = tiles[k - 1]["name"]
                    g = 0.0 if (b is None or not nm) else (1.0 if _same_name(b, nm) else -0.15)
                    if f[k - 1][j - 1] > -1e9 and abs(f[k][j] - (f[k - 1][j - 1] + g)) < 1e-9 and f[k][j] > f[k][j - 1] - 0.35 + 1e-9:
                        place_at[k - 1] = r0 * cols + j - 1
                        k -= 1
                    j -= 1
            for t, c in zip(tiles, place_at):
                v = votes.setdefault(c, {"names": [], "cps": []})
                v["names"].append(t["name"])
                v["cps"].append(t["cp"])
        return votes, shifts

    for _, i in items:
        if readings[i].get("head"):
            head = readings[i]["head"]
    votes, aligned = place({})
    for _ in range(2):   # again against the consensus of the pass before
        votes, aligned = place(consensus(votes))
    if not votes:
        return [], {"tiles": 0, "segments": 0, "aligned": 0, "unaligned": 0, "gaps": []}

    def most(vals):
        vals = [v for v in vals if v is not None and v != ""]
        if not vals:
            return None
        c = {}
        for v in vals:
            c[v] = c.get(v, 0) + 1
        return max(c, key=lambda v: (c[v], len(vals) - vals[::-1].index(v)))

    cells = sorted(votes)
    segs, cur, gaps = [], [], []
    prev = None
    for c in cells:
        if prev is not None and c != prev + 1:
            segs.append(cur)
            cur = []
            gaps.append((prev + 1, c - 1))
        v = votes[c]
        cur.append({"name": most(v["names"]) or "", "cp": most(v["cps"])})
        prev = c
    segs.append(cur)
    out = [{"n": s, "head": head} for s in segs]
    stats = {"tiles": sum(len(s) for s in segs), "segments": len(segs), "aligned": len(items), "unaligned": len(gaps), "gaps": gaps,
             "first_cell": cells[0], "last_cell": cells[-1], "rows": (cells[-1] - cells[0] + 1) / float(cols), "name_shifts": aligned}
    return out, stats


GRID_STOP_MIN_FRAMES = 8     # tracker frames (0.27 s at 30 fps) without scroll that make a stop
GRID_MIN_STOPS = 15          # fewer stops than this and the recording is a continuous scroll: the hybrid is not used
GRID_SEAM_WEIGHT = 0.2       # vote weight of a frame in motion against 1 for the sharp frame of a stop
GRID_SEAM_STEP = 110         # px: stops further apart than this get seam frames between them; two screens <= 106 px apart always share >= 2 whole tile rows (6 tiles)


def find_stop_frames(offsets, min_frames=GRID_STOP_MIN_FRAMES):
    """The sharp frame of every stop, from the tracker: runs of at least `min_frames` consecutive frames whose scroll offset stays within 1 px;
    the middle frame of each run. Returns tracker frame indexes in recording order."""
    out, st = [], None
    for i, o in enumerate(list(offsets) + [None]):
        if st is not None and (o is None or abs(o - offsets[st]) > 1):
            if i - st >= min_frames:
                out.append((st + i - 1) // 2)
            st = None
        if st is None and o is not None:
            st = i
    return out


def plan_seam_frames(stops, offsets, speeds, body, pitch=GRID_ROW_PITCH, step=GRID_SEAM_STEP, tol=25, max_speed=None):
    """Frames to read in addition to the stops. `stops`: tracker frame indexes of the stop frames. Where the clean window of no stop frame
    (the body minus half a tile row at each end) reaches, and wherever two neighbouring stops are further apart than `step` px (so they would not
    share two whole tile rows to be joined by name), frames between them are added at equal spacing: the slowest tracked frame within +-tol px
    of each target (+-3 tol when none is there). Returns {"stops", "seam" (frame indexes, scroll order), "uncovered_by_stops_rows", "uncovered_rows"
    (still uncovered after the seam frames), "gaps" [(start px, end px)]}."""
    half = pitch / 2.0
    pts = sorted(((offsets[i], i) for i in stops if offsets[i] is not None))
    tracked = [(o, speeds[i] if speeds[i] is not None else 0.0, i) for i, o in enumerate(offsets) if o is not None]
    out = {"stops": [i for _, i in pts], "seam": [], "uncovered_by_stops_rows": 0.0, "uncovered_rows": 0.0, "gaps": []}
    if not pts or not tracked:
        return out
    lo = min(t[0] for t in tracked) + half
    hi = max(t[0] for t in tracked) + body - half

    def uncovered(offs):
        cur, gaps = lo, []
        for o in sorted(offs):
            a, b = o + half, o + body - half
            if a > cur:
                gaps.append((cur, a))
            cur = max(cur, b)
        if cur < hi:
            gaps.append((cur, hi))
        return [(a, b) for a, b in gaps if b - a > 1e-6]

    out["uncovered_by_stops_rows"] = round(sum(b - a for a, b in uncovered([o for o, _ in pts])) / pitch, 2)
    tracked.sort()
    chosen = []
    for (oa, _), (ob, _) in zip(pts, pts[1:]):
        d = ob - oa
        if d <= step:
            continue
        n = int(-(-d // step)) - 1
        for k in range(1, n + 1):
            target = oa + d * k / (n + 1)
            near = [t for t in tracked if abs(t[0] - target) <= tol and (max_speed is None or t[1] <= max_speed)]
            if not near:
                near = [t for t in tracked if abs(t[0] - target) <= 3 * tol]
            if near:
                chosen.append(min(near, key=lambda t: (round(t[1], 1), abs(t[0] - target), t[2])))
    seam = sorted({t[2] for t in chosen}, key=lambda i: offsets[i])
    out["seam"] = [i for i in seam if i not in out["stops"]]
    gaps = uncovered([o for o, _ in pts] + [offsets[i] for i in out["seam"]])
    out["gaps"] = gaps
    out["uncovered_rows"] = round(sum(b - a for a, b in gaps) / pitch, 2)
    return out


GRID_FILL_EXTRA = 4   # extra frames read at each break that stays open after the planned frames were joined by name


def describe_breaks(breaks, offsets, body, pitch=GRID_ROW_PITCH):
    """Where assemble_grid's breaks are on the list, from the tracker: for each (frame before, frame after) the scroll px the two clean windows
    leave between them and the tile rows that is (0 when they touch: the frames were then read but not joined by name)."""
    out = []
    half = pitch / 2.0
    for a, b in breaks:
        if a is None or b is None or offsets[a] is None or offsets[b] is None:
            continue
        lo, hi = offsets[a] + body - half, offsets[b] + half
        out.append({"from_px": round(lo), "to_px": round(hi), "unseen_rows": round(max(0.0, hi - lo) / pitch, 2),
                    "rows": (round(lo / pitch) + 1, round(hi / pitch) + 1)})
    return out


def pick_break_frames(offsets, speeds, a, b, limit=GRID_FILL_EXTRA, max_speed=GRID_PLAN_MAX_SPEED):
    """Up to `limit` tracked frames whose scroll position lies between those of frames a and b: the span is cut into `limit` equal parts and the
    slowest frame (below max_speed) of each part is taken. In scroll order."""
    lo, hi = sorted((offsets[a], offsets[b]))
    cand = [i for i, (o, s) in enumerate(zip(offsets, speeds)) if o is not None and s is not None and s <= max_speed and lo < o < hi]
    out = []
    for k in range(limit):
        a0, a1 = lo + (hi - lo) * k / limit, lo + (hi - lo) * (k + 1) / limit
        part = [i for i in cand if a0 <= offsets[i] < a1]
        if part:
            out.append(min(part, key=lambda i: (speeds[i], i)))
    return sorted(set(out), key=lambda i: offsets[i])


def assemble_planned(readings, frames, offsets, speeds, body, extract=None, reader=None, pitch=GRID_ROW_PITCH, weights=None, extra_weight=GRID_SEAM_WEIGHT):
    """The tracked path's assembly: assemble_grid (names) over the planned frames in scroll order; the scroll offsets only explain the breaks.
    When breaks remain, ONE more read: up to GRID_FILL_EXTRA slow frames between the two sides of each break (extract(indexes) -> paths,
    reader(paths) -> readings), merged in scroll order and assembled again; kept when it closes a break or adds tiles.
    readings/frames: one per planned frame (tracker frame index); offsets/speeds: per tracker frame. Returns (readings, stats)."""
    order = sorted(range(len(frames)), key=lambda k: (offsets[frames[k]], frames[k]))
    rd = [readings[k] for k in order]
    fr = [frames[k] for k in order]
    wt = [weights[k] for k in order] if weights is not None else None
    out, st = assemble_grid(rd, indexes=fr, tolerate_drops=True, weights=wt)
    if st["breaks"]:
        for d in describe_breaks(st["breaks"], offsets, body, pitch):
            print(f"[Grid] break at scroll {d['from_px']}-{d['to_px']} px (about rows {d['rows'][0]}-{d['rows'][1]}): tracker says {d['unseen_rows']} row(s) unseen")
    if not st["breaks"] or extract is None or reader is None:
        return out, st
    extra = []
    for a, b in st["breaks"]:
        if a is None or b is None:
            continue
        for i in pick_break_frames(offsets, speeds, a, b):
            if i not in fr and i not in extra:
                extra.append(i)
    fill = {"breaks": len(st["breaks"]), "frames_read": len(extra), "breaks_closed": 0}
    if extra:
        try:
            paths = extract(extra)
            got = reader(paths) if paths else []
        except Exception as ex:
            print(f"[Grid] gap fill read failed ({ex}); keeping the first assembly")
            got = []
        if len(got) == len(extra) and any(g is not None for g in got):
            ws = (wt + [extra_weight] * len(extra)) if wt is not None else [1.0] * (len(fr) + len(extra))
            merged = sorted(zip(fr + extra, rd + list(got), ws), key=lambda pr: (offsets[pr[0]], pr[0]))
            out2, st2 = assemble_grid([r for _, r, _ in merged], indexes=[p for p, _, _ in merged], tolerate_drops=True,
                                      weights=[w for _, _, w in merged] if wt is not None else None)
            closed = len(st["breaks"]) - len(st2["breaks"])
            if closed > 0 or st2["tiles"] > st["tiles"]:
                out, st = out2, st2
                fill["breaks_closed"] = max(0, closed)
    st["gap_fill"] = fill
    print(f"[Grid] gap fill: {fill['breaks']} break(s), {fill['frames_read']} frames read, {fill['breaks_closed']} closed, {len(st['breaks'])} open")
    return out, st


def grid_header_max(readings):
    """The list size the game's header shows (the most common 'max' over the readings), or None."""
    c = {}
    for r in readings:
        m = (r or {}).get("head") and r["head"].get("max")
        if m:
            c[m] = c.get(m, 0) + 1
    return max(c, key=lambda k: c[k]) if c else None


def select_grid_frames(frames):
    """The frames of a grid recording to read: near-identical (paused) ones collapse, but if that leaves under a quarter of a long
    recording the thumbnails cannot tell the scroll positions apart, so every frame is kept; then at most GRID_MAX_FRAMES, evenly spaced."""
    kept = dedupe_similar_frames(frames, GRID_DEDUPE_THRESHOLD, GRID_DEDUPE_SIZE)
    print(f"[Grid] {len(kept)} of {len(frames)} frames remain after dropping paused duplicates")
    if len(frames) >= 40 and len(kept) < len(frames) // 4:
        print("[Grid] that is too few for a scroll: keeping every frame")
        kept = list(frames)
    if len(kept) > GRID_MAX_FRAMES:
        print(f"[Grid] {len(kept)} frames, keeping {GRID_MAX_FRAMES} evenly spaced")
        kept = thin_frames(kept, GRID_MAX_FRAMES)
    return kept


def thin_frames(frames, limit):
    """At most `limit` frames, evenly spaced over the list, first and last kept."""
    if limit < 2 or len(frames) <= limit:
        return list(frames)
    step = (len(frames) - 1) / (limit - 1)
    return [frames[round(i * step)] for i in range(limit)]
GRID_PROMPT = (
    'Each image is a frame from the Pokemon GO Pokemon list in grid view: tiles with the CP number above a picture and the name below, and a header reading "POKEMON n / max". '
    'A tile is ONE card: its CP is the number at the top of that same card, directly above its own picture, and its name is the text under that same picture. The next row is a different card, so never pair a name with the CP of the row below it. '
    'For EACH image, in the order given, report the two numbers of the header (null if the header is not visible) and every tile whose CP and name are both fully visible, in reading order (left to right, top to bottom). '
    'Skip a tile cut off at an edge. Copy each name exactly as shown, a nickname included. Do not read stats, tags, stars or anything else. '
    'Respond with ONLY a JSON array, no markdown fences, one object per image: [{"image": 1, "count": number|null, "max": number|null, "tiles": [{"name": string, "cp": number}]}].'
)


def _grid_num(v):
    """A whole number from a model value, else None (booleans, blanks, fractions and words are not numbers)."""
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, str):
        v = v.strip()
        if not v:
            return None
        try:
            v = float(v)
        except ValueError:
            return None
    if isinstance(v, (int, float)) and v == v and abs(v) != float("inf") and float(v).is_integer():
        return int(v)
    return None


def grid_frame_reading(obj):
    """One image's object from the reply -> {"n": [{"name", "cp"}...], "head": {"count", "max"} | None}; tiles keep the reply's order
    (reading order). A tile needs a name or a CP; a CP that is not a whole number is null."""
    tiles = obj.get("tiles")
    n = []
    for t in (tiles if isinstance(tiles, list) else []):
        if not isinstance(t, dict) or not (t.get("name") or t.get("cp") is not None):
            continue
        n.append({"name": str(t.get("name") or "").strip(), "cp": _grid_num(t.get("cp"))})
    count, mx = _grid_num(obj.get("count")), _grid_num(obj.get("max"))
    return {"n": n, "head": None if count is None and mx is None else {"count": count, "max": mx}}


def grid_readings_from_reply(arr, size):
    """The reply array of one request of `size` frames -> a list of `size` readings, None for a frame the reply does not cover. Frame k is
    the object whose "image" is k+1, else the k-th object (the app's rule)."""
    out = []
    for k in range(size):
        obj = None
        if isinstance(arr, list):
            obj = next((x for x in arr if isinstance(x, dict) and type(x.get("image")) is int and x["image"] == k + 1), None)
            if obj is None and k < len(arr) and isinstance(arr[k], dict):
                obj = arr[k]
        out.append(grid_frame_reading(obj) if obj is not None else None)
    return out


def run_grid_ocr(frame_paths, per=GRID_PER_CALL, tier="bulk"):
    """Reads every frame with the key pool and returns one reading (or None) per frame, in order. Requests of `per` frames go out side by
    side through the same pool, tiers and retries as the other modes; a request no bulk lane could answer goes to the stronger tier."""
    keys = get_gemini_keys()
    if not keys:
        raise RuntimeError("No Gemini API key found. Set GEMINI_API_KEY_1 (and optionally GEMINI_API_KEY_2) as GitHub Actions secrets.")
    chunks = [frame_paths[i:i + per] for i in range(0, len(frame_paths), per)]
    bulk_models, verify_models, pool = _model_pool(keys, False)
    workers = int(os.environ.get("GEMINI_WORKERS") or max(2, len(pool.alive("bulk")) * 4))
    print(f"[Grid] {len(frame_paths)} frames in {len(chunks)} request(s) of up to {per}; bulk {bulk_models}; verify {verify_models}; "
          f"{len(pool.lanes)} lanes, {workers} parallel")

    def make_call(i, model, key, timeout=None):
        reply = call_gemini(GRID_PROMPT, [image_to_base64_jpeg(p) for p in chunks[i]], model, key, "", timeout=timeout)
        arr = extract_json_array(reply)
        if arr is None:
            raise GeminiError("unparseable output", status=-1)
        return arr

    if tier == "verify":   # the stronger models only (the second look at the tiles the bulk tier read once or twice)
        workers = max(1, len(pool.alive("verify")))
        results, _ = gemini_pool.run_batches(pool, range(len(chunks)), make_call, "verify", workers,
                                             max_attempts=len(pool.lanes) * 3, max_wait=60, log=print, deadline=time.time() + VERIFY_BUDGET_S)
        missing = []
    else:
        results, _ = gemini_pool.run_batches(pool, range(len(chunks)), make_call, "bulk", workers,
                                             max_attempts=len(pool.lanes) * 6, log=print, deadline=time.time() + BULK_BUDGET_S)
        missing = [i for i in range(len(chunks)) if results.get(i) is None]
    if missing and pool.alive("verify"):
        print(f"[Grid] {len(missing)} request(s) unread by the bulk tier; trying the verify tier")
        rres, _ = gemini_pool.run_batches(pool, missing, make_call, "verify", len(pool.alive("verify")),
                                          max_attempts=4, max_wait=60, log=print, deadline=time.time() + VERIFY_BUDGET_S)
        for i in missing:
            if rres.get(i) is not None:
                results[i] = rres[i]
    out = []
    for i, chunk in enumerate(chunks):
        out.extend(grid_readings_from_reply(results.get(i), len(chunk)))
    for row in pool.summary():
        print("   " + row)
    return out


GRID_VERIFY_MAX_FRAMES = 160   # the frames re-read by the stronger tier, at most (the ones with the most rare tiles first)
GRID_VERIFY_PER_CALL = 2


def _tile_key(t):
    return (t["name"].lower(), t["cp"])


def rare_grid_keys(readings, most=2):
    """The name + CP pairs seen in at most `most` frames: real tiles are on screen for several frames, so these are mostly misreads
    (or tiles a fast scroll showed once)."""
    seen = {}
    for r in readings:
        if r is not None:
            for k in {_tile_key(t) for t in r["n"]}:
                seen[k] = seen.get(k, 0) + 1
    return {k for k, c in seen.items() if c <= most}


def frames_to_verify(readings, limit=GRID_VERIFY_MAX_FRAMES):
    """Indexes of the frames holding rare tiles, most rare tiles first, at most `limit`, in frame order."""
    rare = rare_grid_keys(readings)
    scored = []
    for i, r in enumerate(readings):
        if r is not None:
            n = sum(1 for t in r["n"] if _tile_key(t) in rare)
            if n:
                scored.append((-n, i))
    return sorted(i for _, i in sorted(scored)[:limit])


def _pair_tiles(old, new):
    """Index pairs (i, j) of the tiles two readings of one frame agree are the same tile, in reading order: tiles whose names are equal
    (a sequence match on the names, so an extra or missing tile in one reading does not shift the others), and, inside a stretch where
    both readings have the same number of tiles but the names differ, tiles whose names are within two edits (a misread letter)."""
    import difflib
    na, nb = [t["name"].lower() for t in old], [t["name"].lower() for t in new]
    pairs = []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, na, nb, autojunk=False).get_opcodes():
        if tag == "equal":
            pairs.extend(zip(range(i1, i2), range(j1, j2)))
        elif tag == "replace" and i2 - i1 == j2 - j1:
            pairs.extend((i, j) for i, j in zip(range(i1, i2), range(j1, j2)) if _edit_distance(na[i], nb[j], 2) <= 2)
    return pairs


def apply_verified_readings(readings, indexes, verified):
    """Takes the stronger tier's tile for each rare tile of a re-read frame. The two readings of a frame are paired tile by tile (_pair_tiles),
    so a frame is still used when the tiers found a different number of tiles. Returns (readings, tiles changed, frames skipped); a frame is
    skipped when the stronger tier did not read it."""
    rare = rare_grid_keys(readings)
    out, changed, skipped = list(readings), 0, 0
    for i, v in zip(indexes, verified):
        r = readings[i]
        if v is None or r is None:
            skipped += 1
            continue
        n = list(r["n"])
        for a, b in _pair_tiles(r["n"], v["n"]):
            old, new = r["n"][a], v["n"][b]
            if _tile_key(old) in rare and _tile_key(new) != _tile_key(old) and (new["name"] or new["cp"] is not None):
                n[a] = new
                changed += 1
        out[i] = {"n": n, "head": r["head"]}
    return out, changed, skipped


def verify_rare_tiles(frames, readings, reader=None, bulk_reader=None):
    """A second look by the stronger models at the frames with the most rare tiles; then the votes are counted again."""
    reader = reader or (lambda paths: run_grid_ocr(paths, per=GRID_VERIFY_PER_CALL, tier="verify"))
    idx = frames_to_verify(readings)
    if not idx:
        return readings, 0
    print(f"[Grid] {len(rare_grid_keys(readings))} rare tile reading(s); the stronger models re-read {len(idx)} frame(s)")
    try:
        verified = reader([frames[i] for i in idx])
    except Exception as ex:
        print(f"[Grid] verify pass failed ({ex}); keeping the first reading")
        return readings, 0
    if verified and all(v is None for v in verified):   # the verify tier is dead (503/429 on every model): the second look goes to the bulk tier
        print("[Grid] the stronger models read nothing; re-reading those frames on the bulk tier")
        try:
            verified = (bulk_reader or run_grid_ocr)([frames[i] for i in idx])
        except Exception as ex:
            print(f"[Grid] bulk re-read failed ({ex}); keeping the first reading")
            return readings, 0
    out, changed, skipped = apply_verified_readings(readings, idx, verified)
    print(f"[Grid] verify pass: {changed} tile(s) changed, {skipped} frame(s) not read by the stronger models")
    out, voted = vote_grid_readings(out)
    return out, changed + voted


def write_grid_import(path, readings, source, now=None):
    """The grid result file. It is always written whole, never merged with an earlier file: a grid check is one recording."""
    import datetime
    frames = [{"i": i, "n": None if r is None else r["n"], "head": None if r is None else r["head"]} for i, r in enumerate(readings)]
    stamp = (now or datetime.datetime.now(datetime.timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ")
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write('{"frames": [\n' + ",\n".join(json.dumps(fr, ensure_ascii=False, separators=(",", ":")) for fr in frames) + "\n],\n")
        f.write('"source": ' + json.dumps(source, ensure_ascii=False) + ',\n"extractedAt": ' + json.dumps(stamp) + "}\n")
    return frames


def run_grid_import(video, out_path, fps, scene_detect, scene_threshold):
    print(f"[Main] Processing grid recording: {video}")
    keys = get_gemini_keys()
    if keys:
        preflight_gemini(keys)
    with tempfile.TemporaryDirectory() as tmpdir:
        tracked = None
        try:
            tracked = track_grid_video(video, tmpdir)
        except Exception as ex:   # the tracked path is an addition: any trouble means the old path runs unchanged
            print(f"[Grid] scroll tracking failed ({ex}); using the stop-based selection")
        hybrid = None
        if tracked:
            tr = tracked[0]
            stops = find_stop_frames(tr["offsets"])
            if len(stops) >= GRID_MIN_STOPS:
                hybrid = plan_seam_frames(stops, tr["offsets"], tr["speeds"], tr["body"])
            else:
                print(f"[Grid] {len(stops)} stops: too few for a stop-and-go recording, using the stop-based selection")
        planned = None
        if hybrid:
            order = sorted(hybrid["stops"] + hybrid["seam"], key=lambda i: (tr["offsets"][i], i))
            print(f"[Grid] hybrid read: {len(hybrid['stops'])} stop frames (sharp) + {len(hybrid['seam'])} seam frames (in motion) = {len(order)} frames, "
                  f"~{-(-len(order) // GRID_PER_CALL)} requests; the stops leave {hybrid['uncovered_by_stops_rows']} rows of the list unseen, "
                  f"{hybrid['uncovered_rows']} still after the seam frames" + (f" at {[(round(a), round(b)) for a, b in hybrid['gaps']]} px" if hybrid["gaps"] else ""))
            planned = extract_planned_frames(video, Path(tmpdir) / "planned", order)
        if planned:
            is_stop = [i in set(hybrid["stops"]) for i in order]
            weights = [1.0 if x else GRID_SEAM_WEIGHT for x in is_stop]
            readings = run_grid_ocr(planned)
            readings, corrected = vote_grid_readings(readings, weights)
            print(f"[Grid] {corrected} tile(s) corrected by the votes of the other frames")
            # the second look goes to the sharp stop frames first; the seam frames in motion are not worth the quota
            sp = [k for k, x in enumerate(is_stop) if x]
            sub, second = verify_rare_tiles([planned[k] for k in sp], [readings[k] for k in sp])
            for k, r in zip(sp, sub):
                readings[k] = r
            print(f"[Grid] {second} tile(s) of the stop frames corrected by the second look")
            heads = grid_header_max(readings)

            def extract_more(idx):
                return extract_planned_frames(video, Path(tmpdir) / "fill", idx)

            readings, st = assemble_planned(readings, order, tr["offsets"], tr["speeds"], tr["body"], extract=extract_more, reader=run_grid_ocr, weights=weights)
            print(f"[Grid] assembled {st['tiles']} tiles in {st['segments']} segment(s) ({st['aligned']} frames lined up by name, {st['unaligned']} breaks)")
            if heads:
                msg = "more than" if st["tiles"] > heads else "of"
                print(f"[Grid] {st['tiles']} tiles {msg} the header's {heads}" + ("  WARNING: more tiles than the game has, some tile is placed twice" if st["tiles"] > heads else ""))
            return _finish_grid_import(readings, out_path, video)
        frames = extract_frames(video, tmpdir, fps, scene_detect, scene_threshold, dedupe_threshold=0)   # 0: no dedup here, select_grid_frames does it
        if not frames:
            print("[Main] No frames extracted — nothing to do.")
            sys.exit(1)
        all_frames = frames
        settled = pick_settled_frames(frames)
        settled_idx = None
        if settled:
            pos_of = {f: i for i, f in enumerate(all_frames)}
            settled_idx = [pos_of[f] for f in settled]
            print(f"[Grid] the recording stops after each swipe: {len(settled)} settled frames of {len(frames)}")
            frames = settled if len(settled) <= GRID_MAX_FRAMES else thin_frames(settled, GRID_MAX_FRAMES)
            if len(frames) != len(settled):
                settled_idx = [pos_of[f] for f in frames]
        else:
            print("[Grid] too few stops for a stop-and-go recording: using the frames of the whole scroll")
            frames = select_grid_frames(frames)
        readings = run_grid_ocr(frames)
        readings, corrected = vote_grid_readings(readings)
        print(f"[Grid] {corrected} tile(s) corrected by the votes of the other frames")
        readings, second = verify_rare_tiles(frames, readings)   # inside the with: it reads the frame files again
        print(f"[Grid] {second} tile(s) corrected by the second look")
        if settled_idx is not None:
            readings, st = assemble_with_gap_fill(readings, settled_idx, all_frames)   # inside the with: it reads the frame files
        else:
            print("[Grid] gap fill skipped: the frames are not a stop-and-go recording (no stop positions)")
            readings, st = assemble_grid(readings)
        print(f"[Grid] assembled {st['tiles']} tiles in {st['segments']} segment(s) ({st['aligned']} frames lined up by name, {st['unaligned']} breaks)")
    _finish_grid_import(readings, out_path, video)


def _finish_grid_import(readings, out_path, video):
    read = sum(1 for r in readings if r is not None)
    if not read:
        print("[Main] ERROR: not one frame could be read (models overloaded or out of quota). Nothing written; re-run later.")
        sys.exit(1)
    path = out_path if str(out_path).endswith(".json") else GRID_OUT
    write_grid_import(path, readings, os.path.basename(str(video)))
    tiles = sum(len(r["n"]) for r in readings if r)
    print(f"[Main] Wrote {len(readings)} frames ({read} read, {len(readings) - read} unread, {tiles} tiles) to {path}")


def main():
    parser = argparse.ArgumentParser(description="Extract Pokemon data from video/screenshots")
    parser.add_argument("--video", help="Path to video file")
    parser.add_argument("--appraisal", help="Path to an APPRAISAL screen recording (reads star tier + full bars only)")
    parser.add_argument("--grid", help="Path to a recording of the game's Pokemon list in grid view (reads name + CP per tile, writes data/grid_import.json)")
    parser.add_argument("--image", help="Path to single image")
    parser.add_argument("--out", default="data/pokemon.csv", help="Output path (CSV for --image, JSON for --video)")
    parser.add_argument("--fps", type=int, default=6, help="Frames per second")
    parser.add_argument("--scene-detect", action="store_true", help="Use scene detection")
    parser.add_argument("--scene-threshold", type=float, default=0.3, help="Scene change threshold")
    parser.add_argument("--json", action="store_true", help="Output JSON instead of CSV (--image path only)")
    args = parser.parse_args()

    if args.appraisal:
        # Appraisal recordings feed the app's "IMPORT IV FROM SERVER" step.
        # IVs are MEASURED off the bars locally (exact, free, no model), and
        # Gemini is used only for the name/CP/HP printed on the same frame.
        print(f"[Main] Processing appraisal recording: {args.appraisal}")
        _trace_set_fps(None if args.scene_detect else args.fps)
        _keys = get_gemini_keys()
        if _keys:
            preflight_gemini(_keys)
        with tempfile.TemporaryDirectory() as tmpdir:
            # The settled-frame read needs 3+ consecutive near-identical frames per sighting, which is exactly what the near-duplicate
            # dedup deletes. The bars are measured locally on every frame (cheap); Gemini still only gets one frame per sighting.
            print("[Extract] near-duplicate dedup skipped (appraisal: still frames are needed for the settle test)")
            frames = extract_frames(args.appraisal, tmpdir, args.fps, args.scene_detect,
                                    args.scene_threshold, native=True, dedupe_threshold=0)
            if not frames:
                print("[Main] No frames extracted \u2014 nothing to do.")
                sys.exit(1)
            items = run_appraisal_pipeline(frames)

        out_path = "data/appraisal_import.json"
        os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
        # The workflow deletes this file before the first video of a fresh session, so this merge only sees same-session data.
        merged, seen = [], {}
        existing = []
        if os.path.exists(out_path):
            try:
                with open(out_path) as f:
                    prev = json.load(f)
                if isinstance(prev, list):
                    existing = prev
            except Exception as exc:
                print(f"[Main] Could not read existing {out_path} ({exc}) — treating as empty")

        def key_of_appraisal(rec):
            return (str(rec.get("name") or "").strip().lower(), rec.get("cp"), rec.get("hp"))

        for rec in existing:
            k = key_of_appraisal(rec)
            if k in seen:
                continue
            seen[k] = len(merged)
            merged.append(rec)
        added = updated = 0
        for rec in items:
            k = key_of_appraisal(rec)
            if k in seen:
                merged[seen[k]] = rec
                updated += 1
            else:
                seen[k] = len(merged)
                merged.append(rec)
                added += 1

        with open(out_path, "w") as f:
            json.dump(merged, f, indent=2)
        exact = sum(1 for it in merged if it.get("atkIV") is not None)
        print(
            f"[Main] Wrote {len(merged)} appraisal readings to {out_path} ({exact} with exact measured IVs) "
            f"— {added} new, {updated} refreshed, {len(existing)} already on file"
        )
        return

    if args.grid:
        run_grid_import(args.grid, args.out, args.fps, args.scene_detect, args.scene_threshold)
        return

    if args.video:
        # The output is the app's video-import JSON schema; dex, IV and rank math happen client-side.
        print(f"[Main] Processing video: {args.video}")
        _keys = get_gemini_keys()
        if _keys:
            preflight_gemini(_keys)
        with tempfile.TemporaryDirectory() as tmpdir:
            frames = extract_frames(args.video, tmpdir, args.fps, args.scene_detect, args.scene_threshold)
            if not frames:
                print("[Main] No frames extracted \u2014 nothing to do.")
                sys.exit(1)
            items = run_gemini_video_ocr(
                frames, prompt=(VIDEO_IMPORT_PROMPT if os.environ.get("PER_FRAME") == "0" else VIDEO_FRAME_PROMPT))

        out_path = args.out
        if out_path.endswith(".csv"):
            out_path = "data/pokemon_import.json"
        os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
        # The workflow deletes this file before the first video of a fresh session, so this merge only sees same-session data.
        # Identity is the triple the client matches on (name + CP + HP): a repeat is a re-read, so the new record wins.
        merged, seen = [], {}
        existing = []
        if os.path.exists(out_path):
            try:
                with open(out_path) as f:
                    prev = json.load(f)
                if isinstance(prev, list):
                    existing = prev
            except Exception as exc:
                print(f"[Main] Could not read existing {out_path} ({exc}) — treating as empty")

        def key_of(rec):
            return (
                str(rec.get("name") or "").strip().lower(),
                rec.get("cp"),
                rec.get("hp"),
            )

        for rec in existing:
            k = key_of(rec)
            if k in seen:
                continue
            seen[k] = len(merged)
            merged.append(rec)
        added = updated = 0
        for rec in items:
            k = key_of(rec)
            if k in seen:
                merged[seen[k]] = rec
                updated += 1
            else:
                seen[k] = len(merged)
                merged.append(rec)
                added += 1

        with open(out_path, "w") as f:
            json.dump(merged, f, indent=2)
        print(
            f"[Main] Wrote {len(merged)} Pokemon to {out_path} "
            f"({added} new, {updated} refreshed, {len(existing)} already on file)"
        )
        return

    # --image goes through the same Gemini reader as --video; a wrong record is worse than no record.
    if not args.image:
        print("[Main] Error: Provide --video, --appraisal or --image")
        sys.exit(1)

    print(f"[Main] Processing image: {args.image}")
    records = run_gemini_video_ocr([args.image])
    for rec in records:
        print(f"  -> Found: {rec.get('name', '?')} CP{rec.get('cp', '?')}")
    print(f"[Main] Total unique records: {len(records)}")

    # Always JSON: the reader emits the app's video-import schema, which a CSV row cannot represent.
    out_path = args.out.replace(".csv", ".json") if args.out.endswith(".csv") else args.out
    if not out_path.endswith(".json"):
        out_path += ".json"
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    with open(out_path, "w") as f:
        json.dump(records, f, indent=2)
    print(f"[Main] Wrote JSON: {out_path}")


if __name__ == "__main__":
    main()
