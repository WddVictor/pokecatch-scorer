const clientSource = [
  'a.POKEDEX=[' +
    '{id:1,name:"Mini Un",key:"mini-one",types:["normal"],stats:{hp:45,atk:50,def:45,spa:40,spd:45,spe:50},captureRate:255,legendary:false,mythical:false,learn:[[1,"thunder-wave"],[1,"tackle"],[8,"poison-sting"],[10,"double-kick"],[12,"seismic-toss"],[15,"self-destruct"],[20,"hyper-beam"]]},' +
    '{id:2,name:"Mini Deux",key:"mini-two",types:["fire"],stats:{hp:70,atk:80,def:65,spa:90,spd:70,spe:85},captureRate:45,legendary:false,mythical:false,learn:[[1,"ember"],[15,"flamethrower"],[20,"dragon-breath"]]},' +
    '{id:3,name:"Mini Trois",key:"mini-three",types:["flying"],stats:{hp:100,atk:100,def:100,spa:110,spd:100,spe:110},captureRate:3,legendary:true,mythical:false,learn:[[1,"aeroblast"],[85,"judgment"]]},' +
    '{id:4,name:"Mini Quatre",key:"mini-four",types:["normal"],stats:{hp:48,atk:48,def:48,spa:48,spd:48,spe:48},captureRate:255,legendary:false,mythical:false,learn:[[1,"growl"]]}' +
    '];',
  'a.EVOLUTIONS={1:[{to:2,level:16}]};',
  'a.MOVES={' +
    'tackle:{name:"Charge",type:"normal",power:40,acc:100,cat:"phys"},' +
    'growl:{name:"Rugissement",type:"normal",power:0,acc:100,cat:"status"},' +
    'ember:{name:"Flamme",type:"fire",power:40,acc:100,cat:"spec"},' +
    'flamethrower:{name:"Lance-Flammes",type:"fire",power:90,acc:100,cat:"spec"},' +
    '"thunder-wave":{name:"Cage-Éclair",type:"electric",power:0,acc:90,cat:"status"},' +
    'hypnosis:{name:"Hypnose",type:"psychic",power:0,acc:60,cat:"status"},' +
    '"poison-sting":{name:"Dard-Venin",type:"poison",power:50,acc:100,cat:"phys"},' +
    '"dragon-breath":{name:"Dracosouffle",type:"dragon",power:60,acc:100,cat:"spec"},' +
    '"mini-form-move":{name:"Mini Forme",type:"flying",power:70,acc:100,cat:"spec"},' +
    '"double-kick":{name:"Double Pied",type:"fighting",power:30,acc:100,cat:"phys"},' +
    '"seismic-toss":{name:"Frappe Atlas",type:"fighting",power:0,acc:100,cat:"phys"},' +
    '"self-destruct":{name:"Destruction",type:"normal",power:200,acc:100,cat:"phys"},' +
    '"hyper-beam":{name:"Ultralaser",type:"normal",power:150,acc:90,cat:"spec"},' +
    'aeroblast:{name:"Aéroblast",type:"flying",power:100,acc:95,cat:"spec"},' +
    'judgment:{name:"Jugement",type:"normal",power:100,acc:100,cat:"spec"},' +
    'inferno:{name:"Feu d\'Enfer",type:"fire",power:100,acc:50,cat:"spec"}' +
    '};',
  'a.TYPE_CHART={' +
    'normal:{rock:.5,ghost:0,steel:.5},' +
    'fire:{fire:.5,water:.5,grass:2,ice:2,bug:2,rock:.5,dragon:.5,steel:2},' +
    'water:{fire:2,water:.5,grass:.5,ground:2,rock:2,dragon:.5},' +
    'electric:{water:2,electric:.5,grass:.5,ground:0,flying:2,dragon:.5},' +
    'grass:{fire:.5,water:2,grass:.5,poison:.5,ground:2,flying:.5,bug:.5,rock:2,dragon:.5,steel:.5},' +
    'ice:{fire:.5,water:.5,grass:2,ice:.5,ground:2,flying:2,dragon:2,steel:.5},' +
    'fighting:{normal:2,ice:2,poison:.5,flying:.5,psychic:.5,bug:.5,rock:2,ghost:0,dark:2,steel:2,fairy:.5},' +
    'poison:{grass:2,poison:.5,ground:.5,rock:.5,ghost:.5,steel:0,fairy:2},' +
    'ground:{fire:2,electric:2,grass:.5,poison:2,flying:0,bug:.5,rock:2,steel:2},' +
    'flying:{electric:.5,grass:2,fighting:2,bug:2,rock:.5,steel:.5},' +
    'psychic:{fighting:2,poison:2,psychic:.5,dark:0,steel:.5},' +
    'bug:{fire:.5,grass:2,fighting:.5,poison:.5,flying:.5,psychic:2,ghost:.5,dark:2,steel:.5,fairy:.5},' +
    'rock:{fire:2,ice:2,fighting:.5,ground:.5,flying:2,bug:2,steel:.5},' +
    'ghost:{normal:0,psychic:2,ghost:2,dark:.5},' +
    'dragon:{dragon:2,steel:.5,fairy:0},' +
    'dark:{fighting:.5,psychic:2,ghost:2,dark:.5,fairy:.5},' +
    'steel:{fire:.5,water:.5,electric:.5,ice:2,rock:2,steel:.5,fairy:2},' +
    'fairy:{fire:.5,fighting:2,poison:.5,dragon:2,dark:2,steel:.5}' +
    '};',
  'a.CONFIG={' +
    'SHINY_STAT_BONUS:.1,SHINY_DEX:{ON:true,MAX:.2,STEPS:10},MAX_LEVEL:100,' +
    'TIER_MIN:{1:1},TIERS:[{key:"common",label:"Commun"},{key:"uncommon",label:"Peu commun"},{key:"rare",label:"Rare"},{key:"legendary",label:"Légendaire"},{key:"unique",label:"Unique"},{key:"mega",label:"Suprême"}],' +
    'TEAM_APART:[[3,[2]]],STAGE_ODDS:[70,25,5],ENEMY_DAMAGE:{wild:1,trainer:1,static:1},' +
    'HP_LEVEL_SCALE:1.5,HP_LEVEL_MAX:2.5,HP_BOOST:1.1,ENEMY_HP_PER_ALLY:.7,' +
    'GYM_DAMAGE:1.3,GYM_HP_MULT:1.3,GYM_TEAM_EXP:.7,' +
    'STATUS_FX:{STAT:{burn:["atk",.75]},DOT_TURNS:5,PARA_TURNS:3},' +
    'BOSS_STATUS:{HURT:60,DOT_TURNS:4,LOCK_MAX:2,LOCK_CD:2,PARA_BLOCK:.2,FADE:{sleep:[2,1],freeze:[2,1],paralysis:[3,2,1]}},' +
    'STATUS_MOVE_CHANCE:.3,STATUS_RESIST:{STEP:.6,FLOOR:.25,EDGE_LANDS:6,ON:["sleep","freeze","paralysis"]},' +
    'FULL_PARA_CHANCE:.25,THAW_CHANCE:.2,CONFUSION_SELF_HIT:.33,MAX_ROUNDS:200,STATUS_SURE:.15,' +
    'TOWER:{MAX_DEX:721,BOSS_EVERY:10,BOSS_TOP:8,SIZE:3,LEVEL_START:50,LEVEL_STEP:1.5,LEVEL_MAX:100,THEME_FLOORS:10,BOSS_LEVEL:3,RANKS:{CURVE:[[35,0],[65,3],[85,6],[160,15]],BOSS:2,OVER_PT:.1}},' +
    'UNDERGROUND:{RANK_MAX:5,RANK_STAT:1.15,GUARD_POOL:10,GUARD_EVERY:10,GUARD_MULT:2,TEAM:3,THEMES:[{key:"volcanic",name:"Volcaniques",types:["fire","rock","ground"]},{key:"flooded",name:"Inondés",types:["water","grass","electric"]}]},' +
    'LEGEND_ZONE:{HP:3,POWER:.5,COUNTER:.3,RAGE:8,BURST:1},' +
    'ELITE:{ON:true,OVER:.1,TIERS:[1,2,3,4,5],REWARDS:{5:"frame"},HURT:{5:60},RESIST:{5:.6},BASE:{hp:6,power:1},HP:{1:1,2:1,3:1,4:1,5:1.25},POWER:{1:1,2:1,3:1,4:1,5:1},LEGENDS:1},' +
    'ACC_CURVE:[40,150,80],MOVE_POWER_OVERRIDES:{"seismic-toss":60},SIGNATURE_POWER:{aeroblast:150},' +
    'MULTI_HIT:{"double-kick":2},MULTI_HIT_ODDS:[.35,.35,.15,.15],' +
    'MOVE_LEVELS:[[65,15],[80,30],[95,45],[110,65],[1/0,85]],' +
    'MOVE_FLOOR_FROM:100,MOVE_GAP_MAX:20,MOVE_STEP:[4,5],MOVE_RECHARGE:["hyper-beam"],MOVE_BLACKLIST:["self-destruct"]' +
    '};',
  'a.FORMS=function(){' +
    'const c={},i={201:[[1,"ember"],[25,"hypnosis"]]},H=[' +
    '{id:201,base:2,slug:"mini-two-form",form:"Forme Test",types:["fire","flying"],stats:{hp:75,atk:85,def:70,spa:95,spd:75,spe:90},single:true,moves:["mini-form-move","ember"]},' +
    '{id:301,base:3,slug:"mini-three-fire-plate",form:"Plaque Feu",types:["fire"],plate:"fire",moves:["mini-form-move"]}' +
    '];' +
    'for(const j of H){j.evo&&(a.EVOLUTIONS[j.id]=j.evo)}' +
    'return{LIST:H,ids:H.map(j=>j.id),isForm:j=>j===201,baseOf:j=>j===201?2:j,single:j=>j===201?2:null}' +
    '}();',
  'a.KALOS={forms:[],megas:[{base:2,slug:"mini-two-mega",types:["fire","dragon"],stats:{hp:100,atk:120,def:100,spa:130,spd:100,spe:120},id:701,tag:"M",form:"Méga"}]};',
  'a.STORY={REGIONS:[{key:"kanto",dex:[1,151]},{key:"kalos",dex:[650,721]}]};',
  'a.STATUS=function(){' +
    'const t={flamethrower:["burn",40],inferno:["burn",100],"thunder-wave":["paralysis",100],hypnosis:["sleep",100],spore:["sleep",100]},' +
    'c={burn:["fire"]},i={},la={status:75,damaging:30,signature:75},X=new Set(["spore","sacred-fire","nuzzle","zap-cannon","inferno","dynamic-punch"]),' +
    'G=ca=>X.has(ca)?la.signature:a.MOVES[ca]&&a.MOVES[ca].power?la.damaging:la.status;' +
    'return{MOVES:t,INFO:i,capOf:G}' +
    '}();',
  'a.Mini=function(){return{}}(),function(){' +
    'const t=()=>a.Game,c=()=>a.POKEDEX,' +
    'W=[{id:3,hp:8,power:.4,region:"kanto",zone:"Mini Cave",dex:[1,151],level:100,counter:"ember",burst:"aeroblast"},{id:1,hp:4,power:.3,region:"kanto",zone:"No Elite",noElite:true,burst:"tackle"},{id:2,hp:5,power:.3,region:"kanto",zone:"Drive",drive:"burn-drive",burst:"ember"},{id:105,boss:1,hp:3.9,power:.8,region:"kanto",zone:"World Boss",wb:true,burst:"aeroblast"}],' +
    'le=[],MZ=[{id:701,base:2,hp:7,power:.5,region:"kalos",zone:"Mega Raid",mega:true,burst:"ember"}];' +
    'return{ZONES:W,ROAM_ZONES:le,MEGA_ZONES:MZ}' +
    '}(),a.LegendZones={ZONES:W,ROAM_ZONES:le,MEGA_ZONES:MZ};',
].join('\n');

const zhSource = [
  '(window.I18N_DATA=window.I18N_DATA||{})["zh-Hans"]={',
  'pokemon:{1:["迷你一","种子宝可梦",""],2:["迷你二","火焰宝可梦",""],3:["迷你三","传说宝可梦",""],4:["迷你四","变身宝可梦",""]},',
  'moves:{tackle:"撞击",growl:"叫声",ember:"火花",flamethrower:"喷射火焰","thunder-wave":"电磁波",hypnosis:"催眠术","poison-sting":"毒针","dragon-breath":"龙息","mini-form-move":"迷你形态光炮","double-kick":"二连踢","seismic-toss":"地球上投","self-destruct":"大自爆","hyper-beam":"破坏光线",aeroblast:"气旋攻击",judgment:"制裁光砾",inferno:"炼狱"},',
  'items:{}',
  '};',
  '(window.I18N=window.I18N||{})["zh-Hans"]={"Forme Test":"测试形态","Plaque Feu":"火之石板","Méga-{name}":"超级{name}","Méga-{name} {xy}":"超级{name}{xy}","Primo-{name}":"原始{name}"};',
].join('\n');

const enSource = [
  '(window.I18N_DATA=window.I18N_DATA||{}).en={',
  'pokemon:{1:["Mini One","Seed Pokémon",""],2:["Mini Two","Flame Pokémon",""],3:["Mini Three","Legendary Pokémon",""],4:["Mini Four","Transform Pokémon",""]},',
  'moves:{tackle:"Tackle",growl:"Growl",ember:"Ember",flamethrower:"Flamethrower","thunder-wave":"Thunder Wave",hypnosis:"Hypnosis","poison-sting":"Poison Sting","dragon-breath":"Dragon Breath","mini-form-move":"Mini Form Blast","double-kick":"Double Kick","seismic-toss":"Seismic Toss","self-destruct":"Self-Destruct","hyper-beam":"Hyper Beam",aeroblast:"Aeroblast",judgment:"Judgment",inferno:"Inferno"},',
  'items:{}',
  '};',
  '(window.I18N=window.I18N||{}).en={"Forme Test":"Test Form","Plaque Feu":"Fire Plate","Méga-{name}":"Mega {name}","Méga-{name} {xy}":"Mega {name} {xy}","Primo-{name}":"Primal {name}"};',
].join('\n');

module.exports = { clientSource, zhSource, enSource };
