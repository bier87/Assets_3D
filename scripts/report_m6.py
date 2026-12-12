"""Self-contained comparison of legacy room anchors and migrated floor anchors."""
from html import escape
from math import sin,cos,radians


def html(report):
    out=['''<!doctype html><html lang="th"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Assets 3D · M6</title><style>
body{font:16px/1.55 system-ui;color:#192f4a;background:#f2f6fa;margin:0}
main{max-width:1060px;margin:auto;padding:4vw}section{background:white;border:1px solid #d2dfed;border-radius:14px;padding:20px;margin:18px 0;break-inside:avoid}
h1,h2{margin:0 0 6px}small{color:#365e8a}strong{color:#075bb6}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:14px}svg{display:block;width:100%;margin:8px 0}
table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
th,td{text-align:left;border-bottom:1px solid #dbe5f0;padding:9px 4px}
@media(max-width:680px){.pair{grid-template-columns:1fr}section{overflow:auto}}
</style><main><small>ASSETS 3D &nbsp; / &nbsp; M6</small><h1>ตรวจตำแหน่งก่อนและหลังย้ายข้อมูล</h1>''']
    out.append('<p>'+escape(report['engine'])+' · '+escape(report['transaction'])+'</p>')
    for msg in report['errors']+report['warnings']:
        out.append('<p>'+escape(msg)+'</p>')
    if report['errors']:
        return ''.join(out)+'</main></html>'
    out.append(f"<strong>{len(report['floors'])} ชั้น · {len(report['spaces'])} พื้นที่ · วางแล้ว {len(report['assets'])} ชิ้น · ยังไม่วาง {len(report['unplaced'])} ชิ้น</strong>")
    out.append('<p>ภาพทั้งสองใช้แกนของห้องเดิมเพื่อเทียบจุดอ้างอิง หมายเลขตรงกับตารางด้านล่าง หน่วยเป็นเมตร ภาพนี้ไม่แสดงขนาดโมเดล</p>')
    for floor in report['floors']:
        out.append(f"<h2>{escape(floor['code'])} · {floor['size'][0]} × {floor['size'][1]} ม.</h2><small>{escape(floor['source'])}</small>")
        places=[s for s in report['spaces'] if s['floor']==floor['id']]
        if not places:
            out.append('<p>ไม่มีพื้นที่เดิมในชั้นนี้</p>')
        for s in places:
            rows=sorted([a for a in report['assets'] if a['room']==s['id']],key=lambda a:a['code'])
            out.append(f"<section><h2>{escape(s['code'])} · {len(rows)} ชิ้น</h2>")
            if not rows:
                out.append('</section>')
                continue
            p=s['points']
            def length(i,j):
                return sum((a-b)**2 for a,b in zip(p[i],p[j]))**.5
            w,d=length(0,1),length(1,2)
            zoom=min(480/w,260/d)
            out.append('<div class="pair">')
            for field,title,color in [('before','ก่อนย้าย','#155fb4'),('after','หลังย้าย · แปลงกลับเข้าแกนห้อง','#008071')]:
                out.append(f'<div><b>{title}</b><svg viewBox="0 0 520 300"><rect x="{260-w*zoom/2}" y="{150-d*zoom/2}" width="{w*zoom}" height="{d*zoom}" fill="#f3f7fc" stroke="#6890b5"/>')
                for i,row in enumerate(rows,1):
                    x,y,z=row[field]
                    if field=='after':
                        x-=s['origin'][0]
                        z-=s['origin'][1]
                        a=radians(s['angle'])
                        x,z=x*cos(a)-z*sin(a),x*sin(a)+z*cos(a)
                    out.append(f'<g transform="translate({260+x*zoom:.4f} {150+z*zoom:.4f})"><title>{escape(row["code"])}</title><circle r="10" fill="{color}"/><text font-size="13" text-anchor="middle" y="4" fill="white">{i}</text></g>')
                out.append('</svg></div>')
            out.append('</div><table><tr><th>#</th><th>Asset</th><th>เดิมในห้อง X / Y / Z</th><th>ใหม่บนชั้น X / Y / Z</th><th>มุม Y</th></tr>')
            for i,row in enumerate(rows,1):
                old,new=[' / '.join(f'{v:.5f}'.rstrip('0').rstrip('.') for v in row[k]) for k in ('before','after')]
                out.append(f'<tr><td>{i}</td><td>{escape(row["code"])}</td><td>{old}</td><td>{new}</td><td>{row["yaw"]}°</td></tr>')
            out.append('</table></section>')
    return ''.join(out)+'</main></html>'
