#!/usr/bin/env python3
"""Extract supplied XP PE resources; record hashes, imports and bounded disassembly.
Requires pefile, Pillow and capstone (analysis dependencies only, never packaged).
Run: PYTHONPATH=/tmp/winoid-sysgame-python python3 tools/sysgame-extract.py
"""
from pathlib import Path
from io import BytesIO
import hashlib, json, re, struct
import pefile
from PIL import Image, ImageDraw
from capstone import Cs, CS_ARCH_X86, CS_MODE_32
ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'sysGame'
OUT = ROOT / 'app/src/main/assets/www/assets/sysgame'
OUT.mkdir(parents=True, exist_ok=True)
ALIASES = {'cards.dll':'cards','扫雷.exe':'minesweeper','纸牌.exe':'solitaire','空当接龙.exe':'freecell','红心大战.exe':'hearts','蜘蛛纸牌.exe':'spider','PINBALL.EXE':'pinball'}
manifest = {'format':1, 'note':'Original binary resources extracted from user supplied files; executable code is not run or packaged.', 'sources':[], 'resources':[]}
def sha(data): return hashlib.sha256(data).hexdigest()
def safe(value): return re.sub(r'[^a-zA-Z0-9_.-]','_',str(value))
def text_strings(data):
 return list(dict.fromkeys(re.findall(r'[\x20-\x7e\u3400-\u9fff]{3,}',data.decode('utf-16le',errors='ignore'))))
def bmp_file(dib):
 header=struct.unpack_from('<I',dib)[0]
 if header==12:
  bpp=struct.unpack_from('<H',dib,10)[0]; colors=(1<<bpp) if bpp<=8 else 0; pixel=12+colors*3
 else:
  bpp=struct.unpack_from('<H',dib,14)[0];compression=struct.unpack_from('<I',dib,16)[0];used=struct.unpack_from('<I',dib,32)[0]
  colors=used or ((1<<bpp) if bpp<=8 else 0);pixel=header+colors*4+(12 if header==40 and compression==3 else 0)
 return b'BM'+struct.pack('<IHHI',len(dib)+14,0,0,pixel+14)+dib
for path in sorted(SOURCE.rglob('*')):
 if not path.is_file():continue
 data=path.read_bytes()
 entry={'path':str(path.relative_to(SOURCE)), 'bytes':len(data),'sha256':sha(data)}
 manifest['sources'].append(entry)
 if path.suffix.lower() not in ('.exe','.dll'):continue
 alias=ALIASES[path.name];directory=OUT/alias;directory.mkdir(exist_ok=True)
 pe=pefile.PE(data=data)
 entry.update(machine=hex(pe.FILE_HEADER.Machine),imageBase=hex(pe.OPTIONAL_HEADER.ImageBase),entryRva=hex(pe.OPTIONAL_HEADER.AddressOfEntryPoint),sections=[{'name':s.Name.rstrip(b'\0').decode(), 'rva':hex(s.VirtualAddress),'bytes':s.SizeOfRawData} for s in pe.sections])
 entry['imports']=[{'dll':i.dll.decode(errors='replace'),'symbols':[j.name.decode(errors='replace') if j.name else '#'+str(j.ordinal) for j in i.imports]} for i in getattr(pe,'DIRECTORY_ENTRY_IMPORT',[])]
 start=pe.OPTIONAL_HEADER.AddressOfEntryPoint;code=pe.get_data(start,192);base=pe.OPTIONAL_HEADER.ImageBase
 entry['entryDisassembly']=[{'address':hex(i.address),'bytes':i.bytes.hex(),'instruction':i.mnemonic+' '+i.op_str}for i in Cs(CS_ARCH_X86,CS_MODE_32).disasm(code,base+start)][:48]
 for typ in pe.DIRECTORY_ENTRY_RESOURCE.entries:
  type_id=str(typ.name or typ.id)
  for item in typ.directory.entries:
   name=str(item.name or item.id)
   for lang in item.directory.entries:
    resource=pe.get_data(lang.data.struct.OffsetToData,lang.data.struct.Size)
    record={'source':alias,'type':type_id,'name':name,'language':lang.id,'bytes':len(resource),'sha256':sha(resource)}
    stem=f'{safe(type_id)}-{safe(name)}-{lang.id}'
    if type_id=='2':
     original=directory/(stem+'.bmp');original.write_bytes(bmp_file(resource))
     image=Image.open(original);target=directory/(stem+'.png');image.convert('RGBA').save(target)
     record.update(file=str(target.relative_to(OUT)),width=image.width,height=image.height,original=str(original.relative_to(OUT)))
    elif type_id=='3':
     ico=b'\0\0\1\0\1\0'+bytes([resource[4] if len(resource)>7 else 0,resource[8]//2 if len(resource)>11 else 0,0,0])+struct.pack('<HHII',1,32,len(resource),22)+resource
     # BITMAPINFOHEADER icon payload includes a doubled mask height; PIL interprets it.
     if resource.startswith(b'\x89PNG'):
      img=Image.open(BytesIO(resource))
     else:
      width,height,planes,bpp=struct.unpack_from('<iiHH',resource,4)
      ico=b'\0\0\1\0\1\0'+bytes([width if width<256 else 0,height//2 if height//2<256 else 0,0,0])+struct.pack('<HHII',planes,bpp,len(resource),22)+resource
      img=Image.open(BytesIO(ico))
     target=directory/(stem+'.png');img.convert('RGBA').save(target);record.update(file=str(target.relative_to(OUT)),width=img.width,height=img.height)
    elif type_id=='WAVE':
     target=directory/(stem+'.wav');target.write_bytes(resource);record['file']=str(target.relative_to(OUT))
    elif type_id=='6':
     values=[];p=0
     for index in range(16):
      count=struct.unpack_from('<H',resource,p)[0];p+=2;value=resource[p:p+count*2].decode('utf-16le');p+=count*2
      if value:values.append({'id':(int(name)-1)*16+index,'text':value})
     record['strings']=values
    elif type_id in ('4','5','9','16'):
     target=directory/(stem+'.bin');target.write_bytes(resource);record['file']=str(target.relative_to(OUT));record['readableText']=text_strings(resource)
    else:continue
    manifest['resources'].append(record)
 icons=[r for r in manifest['resources'] if r['source']==alias and r['type']=='3']
 if icons:
  best=max(icons,key=lambda r:r['width']*r['height']);icon_path=directory/'app-icon.png';icon_path.write_bytes((OUT/best['file']).read_bytes());entry['appIcon']=str(icon_path.relative_to(OUT))
 # Contact sheet is a review artifact only.
 bitmaps=[r for r in manifest['resources'] if r['source']==alias and r['type']=='2']
 if bitmaps:
  sheet=Image.new('RGB',(800,((len(bitmaps)+7)//8)*145),'#888888');draw=ImageDraw.Draw(sheet)
  for index,r in enumerate(bitmaps):
   img=Image.open(OUT/r['file']).convert('RGBA');img.thumbnail((94,122));x=index%8*100;y=index//8*145
   sheet.paste(img,(x,y),img);draw.text((x,y+124),r['name'],fill='white')
  sheet.save('/tmp/sysgame-'+alias+'-sheet.png')
# Preserve supplied pinball art/audio under portable filenames, without EXE/DLL code.
pin=SOURCE/'Pinball (三维弹球)/Pinball';dest=OUT/'pinball';dest.mkdir(exist_ok=True)
Image.open(pin/'table.bmp').convert('RGB').save(dest/'table.png')
for p in pin.glob('*.WAV'):(dest/p.name.lower()).write_bytes(p.read_bytes())
# PARTOUT resource stream: fixed 183-byte header, uint16 group count at 175;
# groups start with uint8 field count; fields use uint8 type + uint32 length,
# except type 0, a directly stored signed short. Parse through the exact EOF.
def parse_dat(path):
 data=path.read_bytes();assert data.startswith(b'PARTOUT(4.0)RESOURCE\0')
 cursor=183;groups=[]
 for group_index in range(struct.unpack_from('<H',data,175)[0]):
  count=data[cursor];cursor+=1;fields=[]
  for _ in range(count):
   typ=data[cursor];cursor+=1
   if typ==0:size=2
   else:size=struct.unpack_from('<I',data,cursor)[0];cursor+=4
   assert cursor+size<=len(data)
   payload=data[cursor:cursor+size];field={'type':typ,'offset':cursor,'bytes':size}
   if typ in (3,9):field['text']=payload.rstrip(b'\0').decode('ascii',errors='replace')
   elif typ in (0,10):field['shorts']=list(struct.unpack('<'+'h'*(size//2),payload))
   elif typ==11:field['floats']=list(struct.unpack('<'+'f'*(size//4),payload))
   field['_payload']=payload;fields.append(field);cursor+=size
  groups.append({'index':group_index,'fields':fields})
 assert cursor==len(data),(cursor,len(data))
 palette=next((f['_payload'] for g in groups for f in g['fields'] if f['type']==5),None)
 if palette:
  rgb=[c for i in range(256)for c in (palette[i*4+2],palette[i*4+1],palette[i*4])]
  for g in groups:
   for f in g['fields']:
    if f['type']!=1:continue
    raw=f['_payload'];res,w,h,x,y,size,flags=struct.unpack_from('<BHHhhIB',raw)
    f.update(width=w,height=h,x=x,y=y,flags=flags,resolution=res)
    if size==((w+3)//4*4)*h:
     image=Image.frombytes('P',(w,h),raw[14:],'raw','P',(w+3)//4*4,-1);image.putpalette(rgb)
     image=image.convert('RGBA')
     # Non-table sprite index 0 represents the transparent surrounding pixels.
     if w<200 or h<300:
      source=Image.frombytes('P',(w,h),raw[14:],'raw','P',(w+3)//4*4,-1)
      image.putalpha(source.point(lambda pixel:0 if pixel==0 else 255,'L'))
     target=dest/f'dat-{g["index"]}.png';image.save(target);f['file']=str(target.relative_to(OUT))
 for g in groups:
  for f in g['fields']:f.pop('_payload',None)
 return {'signature':'PARTOUT(4.0)RESOURCE','groupCount':len(groups),'parsedBytes':cursor,'fileBytes':len(data),'groups':groups}
dat=parse_dat(pin/'PINBALL.DAT')
(dest/'dat-records.json').write_text(json.dumps(dat,ensure_ascii=False,indent=2)+'\n')
manifest['pinballDat']={'groupCount':dat['groupCount'],'parsedBytes':dat['parsedBytes'],'recordFile':'pinball/dat-records.json','tableGroup':107,'paletteGroup':2}
# Bounded runtime selection: primary ground-plane outlines and original art.
def float_tag(group,tag):
 return next((f['floats'] for f in group['fields'] if f.get('floats',[None])[0]==tag),None)
runtime={'sourceSha256':sha((pin/'PINBALL.DAT').read_bytes()),'sprites':{},'walls':[],'targets':[],'bumpers':[],'flippers':[],'sensors':[]}
for group in dat['groups']:
 index=group['index'];name=next((f['text'] for f in group['fields']if f['type']==3),'')
 for field in group['fields']:
  if field.get('file'):runtime['sprites'][str(index)]={k:field[k] for k in ('file','x','y','width','height')}
 points=float_tag(group,600)
 if points and ((280<=index<=305) or index in (308,309,329,330)):
  runtime['walls'].append({'group':index,'points':[[points[2+i*2],points[3+i*2]]for i in range(int(points[1]))]})
 if points and 432<=index<=466:
  runtime['targets'].append({'group':index,'points':[[points[2+i*2],points[3+i*2]]for i in range(int(points[1]))]})
 if name.startswith('a_bump') and points:
  runtime['bumpers'].append({'group':index,'x':points[2],'y':points[3],'radius':points[4]})
 if name in ('a_flip1','a_flip2'):
  runtime['flippers'].append({'group':index,'pivot':float_tag(group,800)[1:3],'rest':float_tag(group,801)[1:3],'raised':float_tag(group,802)[1:3]})
 if name.startswith('a_roll') and points and points[-1]<0:
  runtime['sensors'].append({'group':index,'points':[[points[2+i*2],points[3+i*2]]for i in range(int(points[1]))]})
(dest/'game-data.js').write_text('/* Extracted PINBALL.DAT ground-plane geometry and sprite metadata. */\nwindow.WinoidPinballData='+json.dumps(runtime,separators=(',',':'))+';\n')
manifest['outputs']=[{'file':str(p.relative_to(OUT)),'bytes':p.stat().st_size,'sha256':sha(p.read_bytes())}for p in sorted(OUT.rglob('*'))if p.is_file() and p.name!='manifest.json']
(OUT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'sources':len(manifest['sources']),'resources':len(manifest['resources']),'out':str(OUT)},ensure_ascii=False))
