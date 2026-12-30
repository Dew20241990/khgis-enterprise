#!/usr/bin/env python3
"""Places the photographed road map of the wilaya on the earth, measures how far it can be trusted, and writes the road lines drawn on it.

    python3 wilaya_map.py PHOTO OUT_DIR        # needs GDAL, numpy, pyproj, scipy, opencv

Control points: the printed dot of each commune seat against its published coordinates (GeoAlgeria 2026, from Wikidata and OpenStreetMap).
Nothing here is official. The road lines were drawn by hand on the print, then followed by hand on the photograph.
"""
import csv, json, subprocess, sys
from datetime import date
from pathlib import Path
import numpy as np
from pyproj import Transformer
from scipy.interpolate import RBFInterpolator

here = Path(__file__).parent
gcp = list(csv.DictReader(open(here / 'control_points_wilaya.csv', encoding='utf-8')))
px = np.array([[float(g['px_x']), float(g['px_y'])] for g in gcp])
utm = Transformer.from_crs(4326, 32632, always_xy=True)
ref = np.array([utm.transform(float(g['ref_lng']), float(g['ref_lat'])) for g in gcp])

def affine(p, q): return np.linalg.lstsq(np.c_[p, np.ones(len(p))], q, rcond=None)[0]
def spline(p, q): return RBFInterpolator(p, q, kernel='thin_plate_spline', degree=1)
def rms(e): return float(np.sqrt((e ** 2).mean()))
def left_out(model):
    """Each point placed with the help of all the others: the honest error of a place that is not a control point."""
    out = []
    for i in range(len(px)):
        k = np.arange(len(px)) != i
        q = np.c_[px[i:i + 1], [1]] @ affine(px[k], ref[k]) if model == 'affine' else spline(px[k], ref[k])(px[i:i + 1])
        out.append(np.linalg.norm(q[0] - ref[i]))
    return np.array(out)

A = affine(px, ref); residual = np.linalg.norm(np.c_[px, np.ones(len(px))] @ A - ref, axis=1)
la, ls = left_out('affine'), left_out('spline')
scale = float(np.sqrt(abs(np.linalg.det(A[:2])))); bar = 10000 / 115.0  # the printed bar: 10 km between x = 1168 and x = 1283
report = {
    'date': str(date.today()), 'crs_fit': 'EPSG:32632', 'crs_output': 'EPSG:4326', 'control_points': len(gcp),
    'affine': {'rmse_m': round(rms(residual)), 'max_m': round(float(residual.max())), 'leave_one_out_rmse_m': round(rms(la)), 'leave_one_out_max_m': round(float(la.max()))},
    'thin_plate_spline': {'leave_one_out_rmse_m': round(rms(ls)), 'leave_one_out_median_m': round(float(np.median(ls))), 'leave_one_out_max_m': round(float(ls.max()))},
    'metres_per_pixel_from_control_points': round(scale, 1), 'metres_per_pixel_from_printed_scale_bar': round(bar, 1),
    'points': [{'commune': g['commune_id'], 'label': g['name_on_map'], 'affine_residual_m': round(float(r)), 'left_out_m': round(float(s))} for g, r, s in zip(gcp, residual, ls)],
}
if len(sys.argv) > 2:
    photo, out = sys.argv[1], Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    args = [x for g in gcp for x in ('-gcp', g['px_x'], g['px_y'], g['ref_lng'], g['ref_lat'])]
    # Only the drawing is kept: the table around the sheet carries no information.
    import cv2
    im = cv2.imread(photo); im = im[380:1900, 270:1240]; lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB); light = cv2.GaussianBlur(lab[..., 0], (0, 0), 60); lab[..., 0] = np.clip(lab[..., 0].astype(float) / np.maximum(light, 1) * 235, 0, 255).astype('uint8')
    cv2.imwrite(str(out / 'crop.png'), cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)); args = [x for g in gcp for x in ('-gcp', str(float(g['px_x']) - 270), str(float(g['px_y']) - 380), g['ref_lng'], g['ref_lat'])]
    run = lambda *c: subprocess.run([str(x) for x in c], check=True, stdout=subprocess.DEVNULL)
    run('gdal_translate', '-of', 'GTiff', '-a_srs', 'EPSG:4326', *args, out / 'crop.png', out / 'gcp.tif')
    run('gdalwarp', '-overwrite', '-tps', '-r', 'cubic', '-t_srs', 'EPSG:3857', '-dstalpha', '-tr', 95, 95, out / 'gcp.tif', out / 'wilaya-road-map.tif')
    run('gdal_translate', '-of', 'PNG', out / 'wilaya-road-map.tif', out / 'wilaya-road-map.png')
    info = json.loads(subprocess.run(['gdalinfo', '-json', str(out / 'wilaya-road-map.tif')], check=True, capture_output=True, text=True).stdout)
    (x0, y1), (x1, y0) = info['cornerCoordinates']['upperLeft'], info['cornerCoordinates']['lowerRight']; back = Transformer.from_crs(3857, 4326, always_xy=True)
    (w, s), (e, n) = back.transform(x0, y0), back.transform(x1, y1)
    # The description the platform asks for beside the image (Map settings, Reference maps).
    json.dump({'name': 'Wilaya de Khenchela — carte du réseau routier', 'bounds': [round(v, 6) for v in (w, s, e, n)], 'source': 'Printed sheet "Wilaya de Khenchela" with handwritten roads, photographed; origin and date not stated', 'licenceNote': 'Internal document supplied by the user', 'mapDate': '', 'method': 'Thin plate spline on 20 commune seats, GDAL', 'sourceCrs': 'EPSG:32632',
        'controlPoints': [{'label': g['name_on_map'], 'lng': float(g['ref_lng']), 'lat': float(g['ref_lat']), 'errorM': p['left_out_m']} for g, p in zip(gcp, report['points'])], 'rmseM': report['thin_plate_spline']['leave_one_out_rmse_m'], 'maxErrorM': report['thin_plate_spline']['leave_one_out_max_m'], 'status': 'UNVERIFIED',
        'notes': 'Schematic. Errors are those of a commune seat placed without its own control point. The printed scale bar does not agree with the drawing.'}, open(out / 'wilaya-road-map.json', 'w'), ensure_ascii=False, indent=1)
    for f in ('crop.png', 'gcp.tif', 'gcp.tif.aux.xml', 'wilaya-road-map.png.aux.xml'): (out / f).unlink(missing_ok=True)

    model = spline(px, ref); geo = Transformer.from_crs(32632, 4326, always_xy=True); features = []
    for r in json.load(open(here / 'roads_wilaya.json', encoding='utf-8')):
        lines = []
        for path in r['paths']:
            p = np.array(path, float); fine = [p[0]]
            for a, b in zip(p[:-1], p[1:]): fine += [a + (b - a) * t for t in np.linspace(0, 1, max(int(np.hypot(*(b - a)) // 25), 1) + 1)[1:]]
            lines.append([[round(v, 5) for v in geo.transform(*q)] for q in model(np.array(fine))])
        features.append({'type': 'Feature', 'properties': {**r['properties'], 'source': 'Handwritten roads on the printed sheet "Wilaya de Khenchela" (photograph, undated)', 'verification': 'PRELIMINARY', 'accuracyM': report['thin_plate_spline']['leave_one_out_rmse_m'], 'digitizedOn': report['date'], 'sourceCrs': 'EPSG:32632'}, 'geometry': {'type': 'MultiLineString', 'coordinates': lines}})
    json.dump({'type': 'FeatureCollection', 'name': 'roads-preliminary', 'features': features}, open(here / 'data' / 'roads-preliminary.geojson', 'w'), ensure_ascii=False, separators=(',', ':'))
json.dump(report, open(here / 'data' / 'wilaya-accuracy.json', 'w'), ensure_ascii=False, indent=1); print(json.dumps({k: v for k, v in report.items() if k != 'points'}, indent=1))
