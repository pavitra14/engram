import shutil
def sub(p,a,b):
    s=open(p).read(); assert a in s,(p,a); open(p,'w').write(s.replace(a,b,1))
shutil.copy('diag/diag.ts','src/lib/diag.ts')
p='src/components/NoteEditor.tsx'
sub(p,"import { linkTrigger }","import { typed as dTyped } from '@/lib/diag';\nimport { linkTrigger }")
sub(p,"    onChange?.(now.current);","    dTyped();\n    onChange?.(now.current);")
p='src/lib/draft.ts'
sub(p,"import { DraftSaver }","import { typed as dTyped } from './diag';\nimport { DraftSaver }")
sub(p,"      show(next);\n      start(db)","      show(next);\n      dTyped();\n      start(db)")
p='src/lib/newnote.logic.ts'
sub(p,"import { firstUrl }","import { saved as dSaved, take as dTake } from './diag';\nimport { firstUrl }")
s=open(p).read()
if 'await this.write(await read());' in s: sub(p,'await this.write(await read());',"const dr = await read(); const dt = dTake(); await this.write(dr); dSaved('timed', dt);")
else: sub(p,'await this.write(draft);',"const dt = dTake(); await this.write(draft); dSaved('timed', dt);")
p='src/app/thought/[id].tsx'
s=open(p).read()
if 'await saveNote(db, id, next);' in s:
    sub(p,"import { useBrain }","import { saved as dSaved, take as dTake } from '@/lib/diag';\nimport { useBrain }")
    sub(p,'await saveNote(db, id, next);',"const dt = dTake(); await saveNote(db, id, next); dSaved('on leaving', dt);")
