"""Build public POP product records and local images from approved A-RT sources."""
import argparse
import concurrent.futures
import datetime
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

MALLS = {'abcmart.a-rt.com': 'ABC마트', 'grandstage.a-rt.com': '그랜드스테이지'}
IMAGE_HOST = 'image.a-rt.com'
IMAGE_LIMIT = 6_000_000
CODE = re.compile(r'(?:101[0-9]{7}|[0-9]{7})\Z')
DEFAULT_CODES = ('0116933', '0122536', '0129658', '0130232', '0130750', '0130802', '0131853', '0116599', '0106168')

def trusted_url(value, hosts):
    u = urllib.parse.urlsplit(value)
    return u.scheme == 'https' and u.netloc in hosts

def read_url(url, hosts, headers=None, limit=IMAGE_LIMIT):
    if not trusted_url(url, hosts):
        raise ValueError('A-RT 주소만 사용할 수 있습니다.')
    request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', **(headers or {})})
    with urllib.request.urlopen(request, timeout=14) as response:
        if not trusted_url(response.url, hosts):
            raise ValueError('응답 주소가 A-RT 도메인이 아닙니다.')
        data = response.read(limit + 1)
        if len(data) > limit:
            raise ValueError('응답 크기가 너무 큽니다.')
        return data

def safe_style(value):
    return re.sub(r'[^A-Z0-9-]', '', str(value).upper())

def price(value):
    try:
        amount = int(value)
    except (ValueError, TypeError, OverflowError):
        return None
    return amount if 1000 <= amount <= 9_999_999 else None

def online_sizes(items):
    values = set()
    for item in items or []:
        name = str(item.get('optnName') or item.get('prdtOptnNo') or '')
        if re.fullmatch(r'\d{3}', name) and 100 <= int(name) <= 400:
            values.add(int(name))
    sizes = sorted(values)
    if len(sizes) >= 2:
        step = sizes[1] - sizes[0]
        if step in (5, 10, 15, 20) and all(b - a == step for a, b in zip(sizes, sizes[1:])):
            return f'{sizes[0]}~{sizes[-1]} ({step})'
    return ', '.join(map(str, sizes))

def official_product(code):
    full_code = code if len(code) == 10 else '101' + code
    for host, label in MALLS.items():
        page = f'https://{host}/product/new?prdtNo={full_code}'
        url = f'https://{host}/product/info?prdtNo={full_code}&searchCouponYn=N'
        try:
            payload = json.loads(read_url(url, MALLS, {
                'Referer': page, 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json',
            }, 2_000_000))
            if not payload or str(payload.get('prdtNo')) != full_code or not payload.get('productImage'):
                continue
            style = safe_style(payload.get('styleInfo') or '')
            if not style:
                continue
            pricing = payload.get('productPrice') or {}
            image_url = payload['productImage'][0].get('imageUrl') or ''
            if not trusted_url(image_url, {IMAGE_HOST}):
                continue
            brand = payload.get('brand') or {}
            return {
                'style': style, 'code': full_code, 'color': payload.get('prdtColorInfo') or '',
                'brand': brand.get('brandEnName') or brand.get('brandName') or '',
                'title': payload.get('engPrdtName') or payload.get('prdtName') or style,
                'size': online_sizes(payload.get('productOption')), 'reg': price(pricing.get('normalAmt')),
                'sale': price(pricing.get('sellAmt')), 'page': page, 'source': label, 'imageUrl': image_url,
            }
        except (OSError, ValueError) as error:
            print(f'{full_code} {label}: {error}')
    return None

def from_dashboard_map(path):
    content = json.loads(path.read_text(encoding='utf-8-sig'))
    if not isinstance(content, dict):
        raise ValueError('스타일번호와 사진 경로를 연결한 JSON 객체가 필요합니다.')
    for style, relative in content.items():
        if not isinstance(relative, str) or not safe_style(style):
            continue
        image_url = urllib.parse.urljoin(f'https://{IMAGE_HOST}/', relative)
        if trusted_url(image_url, {IMAGE_HOST}):
            yield {'style': safe_style(style), 'title': style, 'imageUrl': image_url, 'source': '아트닷컴'}

def add_image(record, folder):
    url = record['imageUrl']
    try:
        data = read_url(url, {IMAGE_HOST})
        if data.startswith(b'\xff\xd8\xff'):
            ext = '.jpg'
        elif data.startswith(b'\x89PNG\r\n\x1a\n'):
            ext = '.png'
        elif data[:4] == b'RIFF' and data[8:12] == b'WEBP':
            ext = '.webp'
        else:
            raise ValueError('JPEG·PNG·WebP 사진이 아닙니다.')
        key = record.get('code') or safe_style(record['style'])
        filename = key + ext
        (folder / filename).write_bytes(data)
        return {k: v for k, v in record.items() if k != 'imageUrl' and v not in ('', None)} | {'image': 'catalog/photos/' + filename}
    except (OSError, ValueError) as error:
        print(f"{record['style']}: 사진 수집 실패 ({error})")
        return None

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True, help='POP MAKER 웹 파일이 있는 폴더')
    parser.add_argument('--codes', nargs='+', default=(), help='A-RT의 7자리 또는 101로 시작하는 10자리 상품코드')
    parser.add_argument('--examples', action='store_true', help='첨부 가격표 QR에서 읽은 상품코드 조회')
    parser.add_argument('--img-map', type=Path, help='대시보드 원본 img_map.json')
    args = parser.parse_args()
    codes = tuple(dict.fromkeys([*(DEFAULT_CODES if args.examples else ()), *args.codes]))
    if not codes and not args.img_map:
        parser.error('--codes, --examples 또는 --img-map이 필요합니다.')
    if any(not CODE.fullmatch(code) for code in codes):
        parser.error('상품코드는 7자리 또는 101로 시작하는 10자리 숫자여야 합니다.')
    folder = args.output / 'catalog' / 'photos'
    folder.mkdir(parents=True, exist_ok=True)
    index = folder.parent / 'products.json'
    previous = json.loads(index.read_text(encoding='utf-8')).get('products', []) if index.exists() else []
    kept = {(r.get('code') or r['style']): r for r in previous}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        direct = list(pool.map(official_product, codes))
        for code, product in zip(codes, direct):
            if product is None:
                print(f'{code}: 두 자사몰에서 일치하는 상품을 찾지 못했습니다.')
        records = [product for product in direct if product]
        if args.img_map:
            known_styles = {r['style'] for r in (*previous, *records) if r.get('code')}
            records.extend(r for r in from_dashboard_map(args.img_map) if r['style'] not in known_styles)
        updated = [p for p in pool.map(lambda r: add_image(r, folder), records) if p]
    for product in updated:
        kept[product.get('code') or product['style']] = product
    if not updated:
        raise SystemExit('추가된 상품이 없습니다. 기존 목록을 유지했습니다.')
    payload = {'asOf': datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).date().isoformat(),
               'products': sorted(kept.values(), key=lambda row: (row['style'], row.get('code', '')))}
    temp = index.with_suffix('.tmp')
    temp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temp.replace(index)
    print(f'이번 수집 {len(updated)}개, 전체 {len(kept)}개')

if __name__ == '__main__':
    main()
