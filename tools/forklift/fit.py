# /// script
# requires-python = ">=3.11,<3.12"
# dependencies = ["cadquery==2.6.1"]
# ///
"""Sweep operating solids for the compact C01. CAD axes are X,-Z,Y in mm."""
import json
import math
from pathlib import Path

import cadquery as cq

root = Path(__file__).resolve().parents[2]
spec = json.loads((root / 'src/truck-spec.js').read_text().split('Object.freeze(')[1].split(');')[0])
out = root / 'qa/truck'
out.mkdir(parents=True, exist_ok=True)


def mm(x):
    return spec[x] * 1000


def solid(x, y, z, width, height, depth):
    return cq.Solid.makeBox(width, depth, height, (x-width/2, -z-depth/2, y-height/2))


def tine(sign, y):
    return solid(sign*mm('tineOffset'), y-mm('tineThickness')/2,
                 (mm('face')+mm('tip'))/2, mm('tineWidth'), mm('tineThickness'),
                 mm('face')-mm('tip'))


def wheel(rear, sign, steer):
    key = 'rear' if rear else 'front'
    width = mm(key+'Width')
    radius = mm(key+'Radius')
    x = sign * mm(key+'Offset')
    z = -mm('wheelbase') if rear else 0
    tire = cq.Solid.makeCylinder(radius, width, (x-width/2, z, radius), (1,0,0))
    return tire.rotate((x,z,0), (x,z,1), math.degrees(steer) if rear else 0)


def minimum(label, a, b):
    gap = a.distance(b)
    if gap <= 0:
        raise ValueError(f'{label} has no clearance')
    gaps[label] = min(gaps.get(label, math.inf), gap)


gaps = {}
low, high = mm('minLift'), mm('maxLift')
# The pallet is a conservative envelope of its bottom runners, spacer
# blocks and deck. Only the deck touches the tines after pickup.
width = 802.30
depth = 1213.24
deck = 91.9878
base = 20.534
inner, outer = 85, 238
z = mm('face') - depth/2
assembly = cq.Assembly(name='Truck')
angles = [s * spec['maxSteer']/8 for s in range(-8,9)]
for h in [low, deck, (deck+high)/2, high]:
    elevation = max(h-deck,0)
    bottom = solid(0,elevation+base/2,z,width,base,depth)
    top = solid(0,elevation+deck+25.26,z,width,50.52,depth)
    center = solid(0,elevation+(base+deck)/2,z,2*inner,deck-base,depth)
    if h == low:
        assembly.add(bottom,name='Runners').add(top,name='Deck').add(center,name='Centre')
    for side in (-1,1):
        fork = tine(side,h)
        spacer = solid(side*(outer+width/2)/2,elevation+(base+deck)/2,z,
                       width/2-outer,deck-base,depth)
        minimum('tine_to_outer_spacer',fork,spacer)
        minimum('tine_to_centre_spacer',fork,center)
        minimum('tine_to_runner',fork,bottom)
        if h < deck:
            minimum('initial_tine_to_deck',fork,top)
        elif fork.intersect(top).Volume() > .001 or fork.distance(top) > .001:
            raise ValueError('Expected contact without penetration')
        front = wheel(False,side,0)
        if h == low:
            assembly.add(fork,name=f'Tine{side}').add(spacer,name=f'Spacer{side}')
            assembly.add(front,name=f'Front{side}').add(wheel(True,side,0),name=f'Rear{side}')
        minimum('front_tire_to_fork',front,fork)
        for angle in angles:
            rear = wheel(True,side,angle)
            minimum('front_to_rear_tire',front,rear)
            minimum('rear_tire_to_fork',rear,fork)

# Source USD prismatic travel in m, reduced to the compact machine's scale.
relative = [t - prev for t,prev in zip(spec['stageTravel'],[0]+spec['stageTravel'])]
limits = [1.7298, 1.7437401, 1.343234]
gaps['mast_stroke_reserve'] = min(limit*850-delta*(high-low)
                                    for delta,limit in zip(relative,limits))
if gaps['mast_stroke_reserve'] <= 0:
    raise ValueError('C01 slide exceeds its travel')
assembly.save(str(out/'fit.step'))
print(json.dumps(dict(poses=len(angles)*4, gaps_mm=gaps),indent=2))
