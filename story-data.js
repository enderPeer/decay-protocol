/* ============================================================
   STORY DATA — "Night Shift at UNIT//74": the story-mode campaign.
   Sixteen cells in five acts. Each holds an enemy program built
   around one new card, move, sensor or rule; story.js draws it.
   Pure data (no DOM), so ai/story-check.js can verify every cell
   with the real engine in Node. Card fields use engine op names
   (JIF is IF, JMP is JUMP, REP is REPAIR); moves are MOVES indices.
   ============================================================ */
const STORY = (() => {
  const mentor = {
    name: 'Archivist GRAY',
    avatar: 'p2',
    voice: 'Dry, exact, unhurried. Lab-log fragments, counts everything in rounds and life points, calls you “operator”. Thirty-one years on the night shift; fond of you, would rather crumble than say so.'
  };
  const acts = [
    {id:'I',   title:'Intake',     blurb:'Calibration cells, lead-lined and cold. Three moves and a power dial.'},
    {id:'II',  title:'Wiring',     blurb:'Constructs that read you. LOAD a fact, compare it, jump.'},
    {id:'III', title:'Specimens',  blurb:'Programs that assembled themselves out of spilled cards in the old stacks.'},
    {id:'IV',  title:'The Ledger', blurb:'The deep stacks. Specimens that count, remember and bargain.'},
    {id:'V',   title:'Breach',     blurb:'The lead in the walls is failing. Everything in here has started to rot, you included.'},
  ];

  const chapters = [
  // ───────────────────────────── ACT I · INTAKE ─────────────────────────────
  {
    id:'c01', act:'I', title:'First Light',
    teaches:{label:'OUT · Strike', icon:'strike'},
    enemy:{name:'DUMMY-01', avatar:'random', title:'Crash-test frame',
      desc:'A crate with one card in it. It Strikes for 1 every round and has never won anything.',
      cards:[['OUT',1,1]],
      notes:['OUT Strike ×1: the first OUT it reaches is its move. Power 1, every round, forever.']},
    shield:true,
    unlock:{ops:['OUT'], moves:[1], vars:[], power:5},
    start:[['OUT',1,1]],
    maxCards:14, roundLimit:null,
    brief:[
      'Operator. Welcome to the night shift at <b>UNIT//74</b>. I am Archivist GRAY. I have filed specimens in this archive for thirty-one years and I still have most of my fingers.',
      'Your fighter is a stack of punch cards. Every round both stacks run from line 01, and the first <code>OUT</code> card reached commits a move and a power. You never touch the fight itself. You only write the cards.',
      'Cell 01 holds DUMMY-01: one card, <code>OUT Strike ×1</code>. I have loaded the very same card into your stack. Same card, same result, nobody wins. Turn the dial.'
    ],
    lesson:{title:'OUT · Strike', body:[
      '<code>OUT</code> commits a move. The number after the move is its <b>power</b>. If your program runs out of cards before reaching an <code>OUT</code>, that round is a Stall: no move at all.',
      '<b>Strike X</b> deals X damage. Power up to 5 is free. Both sides start with 60 life; whoever reaches 0 loses.',
      'Strike 5 against the dummy’s Strike 1: you lose 1 a round, it loses 5, and it is at 0 after round 12. If nobody reaches 0, the fight ends after round 25 and the higher life wins. Equal life is a draw.'],
      example:[['OUT',1,5]]},
    watch:'Watch both life bars: it takes your power every round, you take its 1.',
    hints:[
      'Your card and its card are identical. Identical stacks draw.',
      'The number after the move is the power, and anything up to 5 costs nothing.',
      'Change your card to <code>OUT Strike ×5</code>.'],
    goals:[{kind:'win'}, {kind:'rounds', max:12, text:'Win by round 12'}, {kind:'cards', max:1, text:'Use a single card'}],
    solution:[['OUT',1,5]],
    fails:[{cards:[['OUT',1,1]], why:'Strike 1 against Strike 1: both sides lose 1 a round and both have 35 left after round 25. A draw is not a win.'}],
    debrief:'First specimen filed. One card, one move, one number. Everything else in this archive is built on top of that.'
  },
  {
    id:'c02', act:'I', title:'Pile Driver',
    teaches:{label:'Counter', icon:'counter'},
    enemy:{name:'HAMMER-02', avatar:'burn', title:'Pile driver',
      desc:'One card: Strike 5, every round. It never looks at you. It does not need to.',
      cards:[['OUT',1,5]],
      notes:['Strike ×5 every round. No reading, no thinking, no mercy.']},
    shield:true,
    unlock:{ops:[], moves:[4], vars:[], power:5},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'HAMMER-02 hits for 5 every round. So does your stack. Do the arithmetic before you do the fight: both of you lose 5 a round, both of you reach 0 in round 12. Two piles of scrap and a draw.',
      'You cannot out-hit something that hits exactly as hard as you do. You can make it hit itself.',
      'New card in the drawer: <b>Counter</b>.'
    ],
    lesson:{title:'Counter', body:[
      '<b>Counter X</b>: if the other side Strikes this round, its Strike comes back at it, plus X. A Strike 5 into your Counter 5 costs the striker 10, and you take nothing.',
      'Counter also catches a Drain. Against anything else it does nothing at all. You will meet the anything else soon enough.'],
      example:[['OUT',4,5]]},
    watch:'Watch who loses life when its Strike meets your Counter. Not you.',
    hints:[
      'Trading Strike for Strike ends with both of you at 0 in round 12: a draw.',
      'Its move never changes. Pick the one move that punishes a Strike.',
      'One card: <code>OUT Counter ×5</code>.'],
    goals:[{kind:'win'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'rounds', max:6, text:'Win by round 6'}],
    solution:[['OUT',4,5]],
    fails:[{cards:[['OUT',1,5]], why:'Strike 5 into Strike 5: both sides at 0 in round 12. Draw.'}],
    debrief:'Counter turns its strength into its problem. Keep the shape in mind: Counter beats Strike.'
  },
  {
    id:'c03', act:'I', title:'Still Water',
    teaches:{label:'Feint', icon:'feint'},
    enemy:{name:'MIRROR-03', avatar:'p1', title:'Reflector',
      desc:'It Counters every round. Hit it and you hit yourself.',
      cards:[['OUT',4,5]],
      notes:['Counter ×5 every round. Any Strike comes back at you plus 5.']},
    shield:true,
    unlock:{ops:[], moves:[3], vars:[], power:5},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'MIRROR-03 is the last one turned inside out. It Counters every round. Your Strike 5 comes back as 10 into you. Your Counter meets its Counter and nothing happens for 25 rounds.',
      'Some things you do not hit head-on. You go round them.',
      'New card: <b>Feint</b>.'
    ],
    lesson:{title:'Feint', body:[
      '<b>Feint X</b> deals X and slips past Guard and Counter. Feint 5 into a Counter: 5 damage, nothing reflected.',
      'The catch: if the other side Strikes that same round, your Feint deals 0 and you take double its Strike. A Strike 5 catches a Feint for 10.',
      'That closes the circle. <b>Strike beats Feint. Feint beats Counter. Counter beats Strike.</b>'],
      example:[['OUT',3,5]]},
    watch:'Watch the Feint slide past its Counter: 5 in, nothing back.',
    hints:[
      'Your Strike feeds its Counter. Your Counter does nothing to a Counter.',
      'You need a move a Counter cannot touch.',
      '<code>OUT Feint ×5</code>. Twelve rounds, not a scratch.'],
    goals:[{kind:'win'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'rounds', max:12, text:'Win by round 12'}],
    solution:[['OUT',3,5]],
    fails:[
      {cards:[['OUT',1,5]], why:'Every Strike 5 comes back as 10. You are at 0 in round 6.'},
      {cards:[['OUT',4,5]], why:'Counter against Counter: nothing happens for 25 rounds. Draw.'}],
    debrief:'Three moves, one circle. Every specimen in this archive lives somewhere on it.'
  },
  // ───────────────────────────── ACT II · WIRING ─────────────────────────────
  {
    id:'c04', act:'II', title:'Listener',
    teaches:{label:'LOAD · last moves', icon:'load'},
    enemy:{name:'ECHO-04', avatar:'chameleon', title:'Listening frame',
      desc:'It reads your last move with LOAD and Feints with that number as its power.',
      cards:[['LOAD','A','FOE_LAST'], ['OUT',3,'A']],
      notes:[
        'LOAD A ← FOE_LAST: from its side, FOE_LAST is your last move as a number. Strike 1, Feint 3, Counter 4.',
        'Feint with power A. Your last move decides how hard it hits.']},
    shield:true,
    unlock:{ops:['LOAD'], moves:[], vars:['FOE_LAST','MY_LAST'], power:5},
    start:[['LOAD','A','FOE_LAST'], ['OUT',3,5]],
    maxCards:14, roundLimit:null,
    brief:[
      'Act two. The constructs from here on <i>read</i>. ECHO-04 reads one fact every round, your last move as a number, and Feints with that number as its power.',
      'Feint (code 3) and it Feints you for 3. Counter (code 4) and it Feints for 4, and a Feint walks straight past a Counter. Your own move is its ammunition.',
      'I have put a <code>LOAD</code> card on top of your stack. It changes nothing in the fight; it copies the other side’s last move into register A so you can watch the numbers. Watch, then choose.'
    ],
    lesson:{title:'LOAD · FOE_LAST · MY_LAST', body:[
      '<code>LOAD A ← fact</code> copies a fact about the fight into register A or B. Registers are two number slots, and they keep their value from one round to the next.',
      '<b>FOE_LAST</b> is the other side’s last move, <b>MY_LAST</b> your own, as codes: 0 nothing, 1 Strike, 3 Feint, 4 Counter. On round 1 both are 0.',
      'A register can stand in for a power: <code>OUT Feint ×A</code> Feints with whatever A holds.']},
    watch:'Watch register A on both sides. It holds the other side’s last move.',
    hints:[
      'It answers you with a Feint every round. One move beats a Feint.',
      'Strike catches a Feint for double, and Strike is code 1: it can only Feint you for 1.',
      'Change <code>OUT Feint ×5</code> to <code>OUT Strike ×5</code>.'],
    goals:[{kind:'win'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'rounds', max:6, text:'Win by round 6'}],
    solution:[['LOAD','A','FOE_LAST'], ['OUT',1,5]],
    fails:[{cards:[['OUT',4,5]], why:'Counter is code 4: it Feints for 4 every round, straight past your Counter. You are at 0 in round 16.'}],
    debrief:'It read you; you read its code. LOAD turns the fight into numbers. Next, you start making decisions with them.'
  },
  {
    id:'c05', act:'II', title:'Lights Out',
    teaches:{label:'IF', icon:'jif'},
    enemy:{name:'DOZE-05', avatar:'champ6', title:'Half-awake frame',
      desc:'It naps every other round, and it wakes up swinging.',
      cards:[['LOAD','A','MY_LAST'], ['JIF','>',4], ['OUT',1,5]],
      notes:[
        'A = its own last move. 0 means it did nothing.',
        'If A > B (B is still 0), it acted last round and jumps to line 04. There is no line 04: it runs off the end and Stalls. A nap.',
        'Otherwise it wakes and Strikes ×5.']},
    shield:true,
    unlock:{ops:['JIF'], moves:[], vars:[], power:5},
    start:[['LOAD','A','FOE_LAST'], ['JIF','==',4], ['OUT',1,5], ['OUT',1,5]],
    maxCards:14, roundLimit:10,
    brief:[
      'DOZE-05 alternates: Strike, nap, Strike, nap. A nap is a Stall, no move at all. Hit it while it naps, and do not be standing in front of it when it wakes.',
      'Cell 05 runs on a timer. The lights come on after round 10, and if it is still standing then, the test is void. Win by round 10.',
      'That means doing different things on different rounds, which means a decision. New card: <code>IF</code>.'
    ],
    lesson:{title:'IF', body:[
      '<code>IF A == B → 04</code> compares register A with register B. If the comparison is true, the program jumps to line 04; if not, it carries on with the next line.',
      'Registers start at 0, and nothing in your stack writes to B, so B stays 0. After <code>LOAD A ← FOE_LAST</code>, <code>IF A == B</code> asks: did it do nothing last round?',
      'Every comparison is on the card: <, <=, ==, !=, >=, >. A jump past the last line runs off the end: a Stall.'],
      example:[['LOAD','A','FOE_LAST'], ['JIF','==',4], ['OUT',1,5], ['OUT',4,5]]},
    watch:'Watch your IF fire on the rounds right after it naps.',
    hints:[
      'Strike every round wins in round 12. Counter every round wins in round 11. Both too late.',
      'After a nap (its last move is 0) it Strikes. After a Strike, it naps.',
      'Keep the scaffold and change line 04 to <code>OUT Counter ×5</code>.'],
    goals:[{kind:'win', text:'Win by round 10'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'rounds', max:8, text:'Win by round 8'}],
    solution:[['LOAD','A','FOE_LAST'], ['JIF','==',4], ['OUT',1,5], ['OUT',4,5]],
    fails:[
      {cards:[['OUT',1,5]], why:'Strike every round does win, in round 12. The lights come on after round 10.'},
      {cards:[['OUT',4,5]], why:'Counter every round only scores on its waking rounds: round 11.'},
      {cards:[['LOAD','A','FOE_LAST'], ['JIF','==',4], ['OUT',1,5], ['OUT',1,5]], why:'Both branches Strike, so it is Strike every round with extra steps: round 12.'}],
    debrief:'IF lets one stack behave like two. Read a fact, compare, jump. That is all any program in here ever does.'
  },
  {
    id:'c06', act:'II', title:'Second Guess',
    teaches:{label:'SET', icon:'set'},
    enemy:{name:'SECOND GUESS', avatar:'ghost', title:'Contrarian',
      desc:'It never starts anything. If you Struck last round, it Counters. Otherwise it Feints.',
      cards:[['LOAD','A','FOE_LAST'], ['SET','B',1], ['JIF','==',5], ['OUT',3,5], ['OUT',4,5]],
      notes:[
        'A = your last move.',
        'B = 1, the code for Strike.',
        'If you Struck last round, jump to line 05.',
        'Anything else: Feint ×5.',
        'You Struck: Counter ×5.']},
    shield:true,
    unlock:{ops:['SET'], moves:[], vars:[], power:5},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'SECOND GUESS answers your last move. You Struck, it Counters. Anything else, it Feints. Your DOZE program reads the wrong side and is at 0 in round 8.',
      'It is easy to predict, because you always know your own last move: <code>MY_LAST</code>.',
      'To ask “was my last move a Strike?” you need B to hold 1. New card: <code>SET</code>.'
    ],
    lesson:{title:'SET', body:[
      '<code>SET B ← 1</code> puts the number 1 into register B. After that, <code>IF A == B</code> asks: is A equal to 1?',
      'Codes to compare against: 1 Strike, 3 Feint, 4 Counter, 0 nothing.',
      'A register keeps its value until something overwrites it, even across rounds.'],
      example:[['SET','B',1], ['JIF','==',4]]},
    watch:'Watch it flip between Feint and Counter, always one beat behind you.',
    hints:[
      'After your Strike it Counters. After anything else it Feints.',
      'So: if your last move was a Strike, Feint now. Otherwise Strike now.',
      '<code>LOAD A ← MY_LAST</code>, <code>SET B ← 1</code>, <code>IF A == B → 05</code>, <code>OUT Strike ×5</code>, <code>OUT Feint ×5</code>.'],
    goals:[{kind:'win'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'rounds', max:8, text:'Win by round 8'}],
    solution:[['LOAD','A','MY_LAST'], ['SET','B',1], ['JIF','==',5], ['OUT',1,5], ['OUT',3,5]],
    fails:[
      {cards:[['LOAD','A','FOE_LAST'], ['JIF','==',4], ['OUT',1,5], ['OUT',4,5]], why:'Last cell’s program Strikes into its Counter every round after round 2. At 0 in round 8.'},
      {cards:[['OUT',3,5]], why:'Feint every round: it Feints back, 5 for 5, both at 0 in round 12. Draw.'},
      {cards:[['OUT',1,5]], why:'Strike every round: it Counters every round after the first. At 0 in round 7.'}],
    debrief:'SET gives IF something to compare against. You can now answer anything that answers you.'
  },
  {
    id:'c07', act:'II', title:'Overthinker',
    teaches:{label:'Thinking cost · JUMP', icon:'cpu'},
    enemy:{name:'OVERTHINKER', avatar:'champ5', title:'The long way round',
      desc:'It plays whatever beats your last move, and it takes the long way to get there. Most rounds its own thinking costs it 1 or 2 life.',
      cards:[['LOAD','A','FOE_LAST'], ['SET','B',1], ['JIF','==',7], ['SET','B',4], ['JIF','==',8], ['JMP',9], ['OUT',4,5], ['OUT',3,5], ['OUT',1,5]],
      notes:[
        'A = your last move.',
        'B = 1 (Strike).',
        'You Struck: jump to 07, Counter. 4 lines run: free.',
        'B = 4 (Counter).',
        'You Countered: jump to 08, Feint. 6 lines run: 1 life.',
        'Anything else lands here. JUMP always jumps: to 09, Strike. 7 lines run: 2 life.',
        'Counter ×5.',
        'Feint ×5.',
        'Strike ×5.']},
    shield:true,
    unlock:{ops:['JMP'], moves:[], vars:[], power:5},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'This one beats whatever you did last round: Strike gets a Counter, Counter gets a Feint, anything else gets a Strike. Your SECOND GUESS program will scrape a win, about 25 life lighter.',
      'Now read the price tags in its notes. Each round the first 5 lines a program runs are free, and every line after that costs 1 life. OVERTHINKER pays on most rounds. It even pays for a line that does nothing but jump.',
      'To beat it cleanly you need three answers, so a longer program. Make it pay less than it does.'
    ],
    lesson:{title:'Thinking cost · JUMP', body:[
      'Each round, the first 5 lines your program runs are free. Every line after that costs 1 life, paid before the moves land. A line counts every time it runs, the <code>OUT</code> included.',
      '<code>JUMP → 09</code> always jumps to line 09, and costs a line like any other.',
      'If a round’s thinking would cost as much life as you have left, you think yourself to death and lose. A loop that never reaches an <code>OUT</code> is cut off after 40 lines: a Stall that costs 35 life.'],
      example:[['JMP',3], ['OUT',1,5], ['OUT',4,5]]},
    watch:'Watch its life drop by 1 or 2 before any move lands. That is thinking.',
    hints:[
      'It answers YOUR last move. Strike → it Counters. Counter → it Feints. Anything else → it Strikes.',
      'Read MY_LAST and answer its answer: after your Strike, Feint. After your Counter, Strike. Otherwise, Counter.',
      '<code>LOAD A ← MY_LAST</code>, <code>SET B ← 1</code>, <code>IF A == B → 07</code>, <code>SET B ← 4</code>, <code>IF A == B → 08</code>, then <code>OUT Counter</code>, <code>OUT Feint</code>, <code>OUT Strike</code>, all ×5.'],
    goals:[{kind:'win'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'think', max:5, text:'Spend 5 life or less on thinking'}],
    solution:[['LOAD','A','MY_LAST'], ['SET','B',1], ['JIF','==',7], ['SET','B',4], ['JIF','==',8], ['OUT',4,5], ['OUT',3,5], ['OUT',1,5]],
    fails:[
      {cards:[['LOAD','A','FOE_LAST'], ['JIF','==',4], ['OUT',1,5], ['OUT',4,5]], why:'Two cells ago’s program Strikes every round after round 1, straight into its Counters. At 0 in round 8.'},
      {cards:[['LOAD','A','FOE_LAST'], ['SET','B',1], ['JIF','==',5], ['OUT',1,5], ['OUT',4,5]], why:'Reading its last move is one beat late: it answers YOU, not itself. At 0 in round 9.'},
      {cards:[['OUT',4,5]], why:'Counter every round: it Feints every round after the first. At 0 in round 13.'}],
    debrief:'The first five lines a round are free. Put the answer you need most near the top and let the rare ones pay.'
  },
  // ───────────────────────────── ACT III · SPECIMENS ─────────────────────────────
  {
    id:'c08', act:'III', title:'Shell',
    teaches:{label:'Guard', icon:'guard'},
    enemy:{name:'SHELL', avatar:'champ2', title:'The coward',
      desc:'It reads the score, not you. Level: it hides behind Guard. Ahead: it Counters. Behind: it panics and swings.',
      cards:[['LOAD','A','MY_LIFE'], ['LOAD','B','FOE_LIFE'], ['JIF','<',6], ['JIF','==',7], ['OUT',4,5], ['OUT',1,5], ['OUT',2,5]],
      notes:[
        'A = its own life.',
        'B = your life.',
        'Behind (A < B): jump to 06.',
        'Level (A == B): jump to 07.',
        'Ahead: Counter ×5. Sitting on its lead.',
        'Behind: Strike ×5, every round, until it is not behind.',
        'Level: Guard ×5. Absorbs up to 10 of a Strike.']},
    shield:true,
    unlock:{ops:[], moves:[2], vars:[], power:5},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'Act three. These are not my constructs. They are specimens: programs that assembled themselves out of spilled cards in the old stacks. This one I file under SHELL.',
      'It reads the score, not your moves. While the score is level it hides behind <b>Guard</b> and your Strikes vanish into it. Your OVERTHINKER program loses to it.',
      'Find the one move that gets past a Guard. Then work out what a coward does once it is losing.'
    ],
    lesson:{title:'Guard', body:[
      '<b>Guard X</b> absorbs up to 2×X of a Strike or a Drain. Strike 5 into Guard 5: 10 points of room, 0 damage.',
      'Guard does nothing against a Feint. Feint 5 into Guard 5 deals 5.',
      'Guard is a weaker Counter: it stops a Strike and sends nothing back. Specimens use it anyway. Cowards love it.'],
      example:[['OUT',2,5]]},
    watch:'Watch what it does the round after it falls behind.',
    hints:[
      'While the score is level it Guards. One Feint gets through and puts it behind.',
      'Behind, it Strikes every round. Every one of those Strikes can land on your Counter.',
      'Feint on round 1 (its last move is still 0), Counter after that: <code>LOAD A ← FOE_LAST</code>, <code>IF A == B → 04</code>, <code>OUT Counter ×5</code>, <code>OUT Feint ×5</code>.'],
    goals:[{kind:'win'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'rounds', max:7, text:'Win by round 7'}],
    solution:[['LOAD','A','FOE_LAST'], ['JIF','==',4], ['OUT',4,5], ['OUT',3,5]],
    fails:[
      {cards:[['LOAD','A','MY_LAST'], ['SET','B',1], ['JIF','==',7], ['SET','B',4], ['JIF','==',8], ['OUT',4,5], ['OUT',3,5], ['OUT',1,5]], why:'Last cell’s three-way answer reads the wrong thing here. At 0 in round 14.'},
      {cards:[['OUT',1,5]], why:'Strike 5 into Guard 5 for 25 rounds. Nothing lands either way: draw.'},
      {cards:[['OUT',4,5]], why:'Counter against a level score: it Guards, you Counter, 25 rounds of nothing. Draw.'}],
    debrief:'Guard stops a Strike and sends nothing back. A coward that only swings when it is losing will keep swinging into your Counter for as long as it is losing.'
  },
  {
    id:'c09', act:'III', title:'Coil',
    teaches:{label:'Focus · power above 5', icon:'focus'},
    enemy:{name:'COIL', avatar:'siphon', title:'Wound spring',
      desc:'It winds up whenever you do nothing, round 1 included. It answers your Strike with Counter ×12 and any other move with Feint ×12.',
      cards:[['LOAD','A','FOE_LAST'], ['SET','B',1], ['JIF','<',6], ['JIF','==',7], ['OUT',3,12], ['OUT',5,5], ['OUT',4,12]],
      notes:[
        'A = your last move.',
        'B = 1 (Strike).',
        'You did nothing last round (round 1 counts): jump to 06.',
        'You Struck: jump to 07.',
        'Anything else: Feint ×12. 5 is free; the rest is paid from its stored focus, if it has any.',
        'Wind-up: Focus ×5. Stores 5 focus.',
        'Counter ×12, paid the same way.']},
    shield:true,
    unlock:{ops:[], moves:[5], vars:[], power:12},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'COIL winds up on round 1: it Focuses and stores 5. Its other cards say 12, and 5 stored pays for one of them at 10. After that its 12s land as 5s, unless you hand it another round of nothing to wind up in.',
      'Power above 5 is never free. It is paid point for point out of stored focus, and without focus anything above 5 counts as 5.',
      'It answers your Strike with a Counter, and a Counter does nothing to a Focus. It answers any other move with a Feint, and a Strike catches a Feint for double. There is a rhythm in there.'
    ],
    lesson:{title:'Focus · power above 5', body:[
      '<b>Focus X</b> stores min(X, 5) focus, 12 at most. That round you take +50% damage from anything that hits you.',
      'Power up to 5 is free. Power above 5 is paid 1:1 from stored focus: <code>OUT Strike ×12</code> with 5 stored hits for 10 and empties the store.',
      'Double damage doubles all of it: a Strike 10 that catches a Feint deals 20.'],
      example:[['OUT',5,5], ['OUT',1,12]]},
    watch:'Watch your focus fill on its Counter rounds and empty into its Feints.',
    hints:[
      'Strike, and it Counters next round. A Counter does nothing to a Focus: that is your safe round to store.',
      'Focus, and it Feints next round. Strike catches a Feint for double, and your stored focus makes the Strike bigger.',
      'Alternate: after a Focus, <code>OUT Strike ×12</code>; otherwise <code>OUT Focus ×5</code>. Use <code>LOAD A ← MY_LAST</code> and <code>SET B ← 5</code>.'],
    goals:[{kind:'win'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'rounds', max:6, text:'Win by round 6'}],
    solution:[['LOAD','A','MY_LAST'], ['SET','B',5], ['JIF','==',5], ['OUT',5,5], ['OUT',1,12]],
    fails:[
      {cards:[['LOAD','A','FOE_LAST'], ['JIF','==',4], ['OUT',4,5], ['OUT',3,5]], why:'The SHELL trick: Counter every round after the first, and it Feints past every Counter. At 0 in round 12.'},
      {cards:[['OUT',1,5]], why:'Strike every round: it Counters every round after the first, the first one for 15. At 0 in round 7.'},
      {cards:[['OUT',3,5]], why:'Feint every round: it Feints back, 5 for 5 after its one big hit. Both at 0 in round 12: draw.'}],
    debrief:'Focus is a loan against your next round: +50% damage now, more power later. Spend it where the damage doubles.'
  },
  {
    id:'c10', act:'III', title:'Leech',
    teaches:{label:'Drain', icon:'drain'},
    enemy:{name:'LEECH', avatar:'leech', title:'Parasite',
      desc:'It Drains you every round and heals on what it takes. It only lets go when you Counter, and then it Feints past you.',
      cards:[['LOAD','A','FOE_LAST'], ['SET','B',4], ['JIF','==',5], ['OUT',7,5], ['OUT',3,5]],
      notes:[
        'A = your last move.',
        'B = 4 (Counter).',
        'You Countered: jump to 05.',
        'Otherwise: Drain ×5. Deals 3, heals itself 2.',
        'Feint ×5, around your next Counter.']},
    shield:true,
    unlock:{ops:[], moves:[7], vars:[], power:12},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'LEECH. Drain 5 takes 3 from you and puts 2 back into it. Strike it every round and you both lose 3 a round: round 20, two husks, a draw.',
      'It fears exactly one thing. Read line 03: after your Counter it stops draining and Feints instead.',
      'New card: <b>Drain</b>. Mostly so you understand what it is doing to you.'
    ],
    lesson:{title:'Drain', body:[
      '<b>Drain X</b> deals half of X, rounded up, and heals the drainer by half of what it dealt, rounded up. Drain 5: 3 damage, 2 healed. Life never goes above 60.',
      'Guard G takes 2×G off a Drain. Counter C catches it: the drainer takes half of X plus C. Drain 5 into Counter 5: 8 back.'],
      example:[['OUT',7,5]]},
    watch:'Watch its life creep back up every time a Drain lands.',
    hints:[
      'Counter its Drain: 8 back. Then it Feints, because you Countered.',
      'A Strike catches that Feint for 10. You did not Counter, so next round it Drains again.',
      'Read its last move: <code>LOAD A ← FOE_LAST</code>, <code>SET B ← 7</code>, <code>IF A == B → 05</code>, <code>OUT Counter ×5</code>, <code>OUT Strike ×5</code>.'],
    goals:[{kind:'win'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'rounds', max:7, text:'Win by round 7'}],
    solution:[['LOAD','A','FOE_LAST'], ['SET','B',7], ['JIF','==',5], ['OUT',4,5], ['OUT',1,5]],
    fails:[
      {cards:[['LOAD','A','MY_LAST'], ['SET','B',5], ['JIF','==',5], ['OUT',5,5], ['OUT',1,12]], why:'COIL’s rhythm: every Focus round takes a Drain at +50%. At 0 in round 15.'},
      {cards:[['OUT',1,5]], why:'Strike every round: you lose 3, it loses 3. Both at 0 in round 20: draw.'},
      {cards:[['OUT',4,5]], why:'Counter every round: one Drain caught, then it Feints past every Counter. At 0 in round 13.'}],
    debrief:'Drain is a Strike that keeps half the change. Counter catches it, and anything that only fears your Counter can be steered with it.'
  },
  // ───────────────────────────── ACT IV · THE LEDGER ─────────────────────────────
  {
    id:'c11', act:'IV', title:'Tally',
    teaches:{label:'ADD · SUB', icon:'add'},
    enemy:{name:'TALLY', avatar:'champ3', title:'Clockwork',
      desc:'It counts to three with a register: two rounds behind Guard, a Strike on three, then it starts again.',
      cards:[['ADD','A',1], ['SET','B',3], ['JIF','<',6], ['SUB','A',3], ['OUT',1,5], ['OUT',2,5]],
      notes:[
        'A = A + 1. A remembers last round, so A counts: 1, 2, 3.',
        'B = 3.',
        'A below 3: jump to 06.',
        'A reached 3: take 3 away, back to 0.',
        'Every third round: Strike ×5.',
        'Counts 1 and 2: Guard ×5.']},
    shield:true,
    unlock:{ops:['ADD','SUB'], moves:[], vars:[], power:12},
    start:[['ADD','A',1], ['SET','B',3], ['JIF','<',6], ['SUB','A',3], ['OUT',4,5], ['OUT',4,5]],
    maxCards:14, roundLimit:10,
    brief:[
      'Act four: the deep stacks. Specimens down here keep books. TALLY counts with a register: Guard, Guard, Strike. Its last move does not tell you where it is in the count; a Guard can be followed by a Guard or by a Strike.',
      'Feint gets through its Guard for 5. Counter its Strike for 10. Get the order wrong and its Strike catches your Feint for 10.',
      'Cell 11’s recorder holds 10 rounds of tape. Win before it runs out. I copied its clock into your stack. You decide what happens on each count.'
    ],
    lesson:{title:'ADD · SUB', body:[
      '<code>ADD A += 1</code> adds to a register; <code>SUB A −= 3</code> takes away. The amount can be a number or the other register.',
      'Registers keep their values between rounds, so an <code>ADD A += 1</code> that runs every round counts the rounds: 1, 2, 3, 4…',
      'Count to 3, then <code>SUB A −= 3</code> back to 0, and you have a clock that repeats every 3 rounds.'],
      example:[['ADD','A',1], ['SET','B',3], ['JIF','<',6], ['SUB','A',3]]},
    watch:'Watch register A count 1, 2, 3 on both sides, in step.',
    hints:[
      'Your clock and its clock tick together. On counts 1 and 2 it Guards; on count 3 it Strikes.',
      'Feint through the Guard on counts 1 and 2. Counter on count 3.',
      'In the scaffold, line 05 runs on count 3 and line 06 on counts 1 and 2. Make line 06 <code>OUT Feint ×5</code>.'],
    goals:[{kind:'win', text:'Win by round 10'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'think', max:0, text:'Spend no life on thinking'}],
    solution:[['ADD','A',1], ['SET','B',3], ['JIF','<',6], ['SUB','A',3], ['OUT',4,5], ['OUT',3,5]],
    fails:[
      {cards:[['LOAD','A','FOE_LAST'], ['SET','B',7], ['JIF','==',5], ['OUT',4,5], ['OUT',1,5]], why:'LEECH’s answer becomes Counter every round here: two Guards for nothing, then one Strike caught. Round 18, long after the tape runs out.'},
      {cards:[['OUT',3,5]], why:'Feint every round: 5, 5, then its Strike catches you for 10. You do win, in round 17. The tape ran out at 10.'},
      {cards:[['ADD','A',1], ['SET','B',3], ['JIF','<',6], ['SUB','A',3], ['OUT',4,5], ['OUT',4,5]], why:'The untouched scaffold Counters every count: round 18.'}],
    debrief:'A register that keeps counting is a clock. Anything that runs on a schedule can be read by a clock of your own.'
  },
  {
    id:'c12', act:'IV', title:'Stutter',
    teaches:{label:'SWAP', icon:'swap'},
    enemy:{name:'STUTTER', avatar:'ghost', title:'Double-tap',
      desc:'It does everything twice: Feint, Feint, Counter, Counter. It remembers its last two moves with SWAP.',
      cards:[['SWAP'], ['LOAD','A','MY_LAST'], ['JIF','==',7], ['SET','B',3], ['JIF','==',9], ['OUT',4,5], ['SET','B',3], ['JIF','==',6], ['OUT',3,5]],
      notes:[
        'SWAP: A and B trade values. B now holds what it loaded last round: its move from two rounds ago.',
        'A = its last move.',
        'Same move twice in a row: jump to 07 and switch.',
        'B = 3 (Feint).',
        'Its last move was a single Feint: jump to 09 and Feint again.',
        'Its last move was a single Counter: Counter ×5 again.',
        'B = 3 (Feint).',
        'Two Feints in a row: jump to 06, Counter.',
        'Two Counters in a row, or round 1: Feint ×5.']},
    shield:true,
    unlock:{ops:['SWAP'], moves:[], vars:[], power:12},
    start:null, maxCards:14, roundLimit:9,
    brief:[
      'STUTTER does everything twice. Feint, Feint, Counter, Counter, and round again. After a Feint, its last move cannot tell you whether a Feint or a Counter comes next.',
      'It keeps track with <code>SWAP</code>: what it loaded last round slides into B, the new value goes into A, and <code>IF A == B</code> asks “did I just do the same thing twice?”',
      'Cell 12 vents after round 9. Do what it does: remember two rounds, not one.'
    ],
    lesson:{title:'SWAP', body:[
      '<code>SWAP</code> exchanges the values of A and B.',
      'Because registers keep their values, <code>SWAP</code> followed by <code>LOAD A ← FOE_LAST</code> leaves its move from two rounds ago in B and its last move in A.',
      'Next round’s SWAP moves A into B, so leave A alone after the LOAD. B is free to reuse once you have compared.'],
      example:[['SWAP'], ['LOAD','A','FOE_LAST'], ['JIF','==',5]]},
    watch:'Watch B on both sides: it always holds the move from two rounds back.',
    hints:[
      'If its last two moves were the same, it switches. If they were different, it repeats.',
      'It is about to Feint: Strike. It is about to Counter: Feint.',
      '<code>SWAP</code>, <code>LOAD A ← FOE_LAST</code>, <code>IF A == B → 07</code>, <code>SET B ← 3</code>, <code>IF A == B → 09</code>, <code>OUT Feint ×5</code>, <code>SET B ← 3</code>, <code>IF A == B → 06</code>, <code>OUT Strike ×5</code>.'],
    goals:[{kind:'win', text:'Win by round 9'}, {kind:'hurt', max:0, text:'Take no damage'}, {kind:'rounds', max:7, text:'Win by round 7'}],
    solution:[['SWAP'], ['LOAD','A','FOE_LAST'], ['JIF','==',7], ['SET','B',3], ['JIF','==',9], ['OUT',3,5], ['SET','B',3], ['JIF','==',6], ['OUT',1,5]],
    fails:[
      {cards:[['ADD','A',1], ['SET','B',3], ['JIF','<',6], ['SUB','A',3], ['OUT',4,5], ['OUT',3,5]], why:'TALLY’s clock counts to 3; STUTTER counts to 4. They drift apart and you win only in round 14.'},
      {cards:[['OUT',1,5]], why:'Strike every round: two Feints caught, then two Counters reflected, over and over. You do win in round 10, when its own thinking finishes it. One round too slow.'},
      {cards:[['OUT',3,5]], why:'Feint every round: trades with its Feints, free hits on its Counters. Round 10: one round too slow.'}],
    debrief:'One SWAP and a register remembers two rounds instead of one. Patterns that come in pairs stop being invisible.'
  },
  {
    id:'c13', act:'IV', title:'White Flag',
    teaches:{label:'Heal · Yield', icon:'heal'},
    enemy:{name:'ENVOY', avatar:'chameleon', title:'Negotiator',
      desc:'It answers whatever you did last round, and it keeps terms: it surrenders to anyone who Heals with 6 or more focus in front of it.',
      cards:[['LOAD','A','FOE_LAST'], ['SET','B',3], ['JIF','<',12], ['JIF','==',11], ['SET','B',6], ['JIF','==',9], ['JIF','>',12], ['OUT',3,5],
             ['LOAD','A','FOE_POW'], ['JIF','>=',13], ['OUT',1,5], ['OUT',4,5], ['OUT',8,0]],
      notes:[
        'A = your last move.',
        'B = 3.',
        'You Struck, Guarded or did nothing: jump to 12, Counter.',
        'You Feinted: jump to 11, Strike.',
        'B = 6 (Heal).',
        'You Healed: jump to 09 and check how much.',
        'You Drained: jump to 12, Counter.',
        'You Countered or Focused: Feint ×5.',
        'A = your last power. On a Heal, that is how much stored focus it spent.',
        '6 or more: jump to 13.',
        'Strike ×5. Also its answer to a heal under 6.',
        'Counter ×5.',
        'Yield: it gives up on the spot, keeping half its life.']},
    shield:true,
    unlock:{ops:[], moves:[6,8], vars:[], power:12},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'ENVOY. Long, touchy, and it keeps terms. Line 10: Heal with 6 or more focus in front of it and it <b>Yields</b>.',
      'Heal turns stored focus into life. One Focus stores 5, which is not enough; you need two. Every Focus you make is answered with a Feint, and every Strike with a Counter. A Counter does nothing to a Focus.',
      'Plan four rounds, count them with a register, then Heal. Or grind it to 0 the long way. I prefer the paperwork.'
    ],
    lesson:{title:'Heal · Yield', body:[
      '<b>Heal X</b> turns up to X stored focus into life. <code>OUT Heal ×12</code> with 10 stored heals 10 and empties the store. Life never goes above 60. With nothing stored, Heal heals nothing.',
      'The power of a Heal is how much stored focus it spent. That is the number ENVOY reads with <code>LOAD A ← FOE_POW</code>.',
      '<b>Yield</b> ends the fight at once: the yielder loses and keeps half its life. You will never need it. Some specimens do.'],
      example:[['OUT',5,5], ['OUT',6,12]]},
    watch:'Watch line 10 light up the round after your Heal.',
    hints:[
      'Round 1 it Counters, because there is nothing to read yet. Safe round to Focus.',
      'After your Focus it Feints: Strike catches it. After your Strike it Counters: Focus again. Now 10 is stored: Heal ×12.',
      'Count the rounds: <code>ADD A += 1</code>, <code>SET B ← 2</code>, <code>IF A == B → 07</code>, <code>SET B ← 4</code>, <code>IF A == B → 08</code>, <code>OUT Focus ×5</code>, <code>OUT Strike ×5</code>, <code>OUT Heal ×12</code>.'],
    goals:[{kind:'win'}, {kind:'rounds', max:5, text:'Make it yield by round 5'}, {kind:'life', min:55, text:'Finish with 55 life or more'}],
    solution:[['ADD','A',1], ['SET','B',2], ['JIF','==',7], ['SET','B',4], ['JIF','==',8], ['OUT',5,5], ['OUT',1,5], ['OUT',6,12]],
    fails:[
      {cards:[['SWAP'], ['LOAD','A','FOE_LAST'], ['JIF','==',7], ['SET','B',3], ['JIF','==',9], ['OUT',3,5], ['SET','B',3], ['JIF','==',6], ['OUT',1,5]], why:'STUTTER’s reader keeps Feinting into its Strikes and pays 1 life a round to think. Thinks itself to death in round 10.'},
      {cards:[['LOAD','A','MY_LAST'], ['SET','B',5], ['JIF','==',5], ['OUT',5,5], ['OUT',6,12]], why:'Focus once, Heal once: 5 healed, under its terms. Every Heal is cancelled by a Feint, and every Focus after the first takes a Strike at +50%. At 0 in round 17.'},
      {cards:[['OUT',6,5]], why:'Heal with nothing stored heals nothing. It Strikes every empty Heal. At 0 in round 13.'}],
    debrief:'Heal is slow life: two Focus rounds for 10. Yield is the last move on the list. ENVOY used it. With luck, you never will.'
  },
  // ───────────────────────────── ACT V · BREACH ─────────────────────────────
  {
    id:'c14', act:'V', title:'Half-Life',
    teaches:{label:'Decay', icon:'rad'},
    enemy:{name:'ROT', avatar:'champ4', title:'Dead weight',
      desc:'It Counters, and Strikes the round after you Feint. Its first line jumps over two dead cards it stopped using long ago.',
      cards:[['JMP',4], ['OUT',7,12], ['JMP',1], ['LOAD','A','FOE_LAST'], ['SET','B',3], ['JIF','==',8], ['OUT',4,5], ['OUT',1,5]],
      notes:[
        'JUMP → 04: skips its own dead code. Runs every round.',
        'Dead code: never runs, so it rots three times as fast. When it crumbles, every line below moves up one.',
        'Dead JUMP back to 01. If line 01 ever drifts to point here, the two jumps bounce it back and forth until it overheats.',
        'A = your last move.',
        'B = 3 (Feint).',
        'You Feinted: jump to 08.',
        'Otherwise: Counter ×5.',
        'Strike ×5, to catch your next Feint.']},
    shield:false,
    unlock:{ops:[], moves:[], vars:[], power:12},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'Act five. The lead in these walls is older than I am, and as of tonight it is not holding. Cell 14 is hot. Every card in it, yours included, is decaying.',
      'ROT has been rotting for years. Its first line jumps over two dead cards. Watch them go first, and when one crumbles, watch every line below it move up one while its jumps keep their old numbers.',
      'The specimen is simple: it Counters, and it Strikes the round after you Feint. The hard part is keeping your own program in one piece long enough to win.'
    ],
    lesson:{title:'Decay', body:[
      'In a hot cell every card has 3 integrity pips. Each round each card may decay and lose a pip. A decay that does not finish the card off mutates it 70% of the time: a number drifts, a move or comparison changes, a jump target moves, SWAP turns into ADD, JUMP into IF.',
      'At 0 pips the card crumbles to dust. Every line below it moves up one, so jump targets now point somewhere else.',
      'A line that ran this round decays at half the base rate; a line that did not run, at 1.5 times it: three times as fast. Half-lives in rounds: OUT 4, IF and JUMP 5, LOAD 6, ADD and SUB 7, SET 8, SWAP 9, REPAIR 10. Radiation rises 4% every round, so long fights rot faster.',
      'Stored focus is unstable too: in a hot cell each stored point has a 10% chance to evaporate every round.']},
    watch:'Watch the integrity pips on its dead lines. Then watch your own.',
    hints:[
      'Feint into its Counter for 5. It Strikes next round, so Counter that for 10. Alternate.',
      'Fewer moving parts rot less. You do not need to read anything: a register can remember what you did last.',
      'A flip-flop: <code>IF A == B → 04</code>, <code>SET A ← 0</code>, <code>OUT Counter ×5</code>, <code>SET A ← 1</code>, <code>OUT Feint ×5</code>.'],
    goals:[{kind:'win'}, {kind:'hurt', max:15, text:'Take 15 damage or less'}, {kind:'crumble', max:0, text:'Lose no cards to decay'}],
    solution:[['JIF','==',4], ['SET','A',0], ['OUT',4,5], ['SET','A',1], ['OUT',3,5]],
    fails:[
      {cards:[['ADD','A',1], ['SET','B',2], ['JIF','==',7], ['SET','B',4], ['JIF','==',8], ['OUT',5,5], ['OUT',1,5], ['OUT',6,12]], why:'ENVOY’s script: its round-2 Strike lands on a Counter, and after round 4 it only Focuses, which never hurts a Counter. It ends on points, usually ROT’s.'},
      {cards:[['OUT',1,5]], why:'Strike every round walks into its Counter: 10 a round.'}],
    debrief:'Decay does not care how clever a program is. Short programs whose lines keep running rot slowest, and every extra round is more radiation.'
  },
  {
    id:'c15', act:'V', title:'Patchwork',
    teaches:{label:'REPAIR', icon:'rep'},
    enemy:{name:'MENDER', avatar:'mender', title:'Self-stitcher',
      desc:'It Counters your Strikes and Feints everything else. Its first line runs REPAIR on its IF every round.',
      cards:[['REP',4], ['LOAD','A','FOE_LAST'], ['SET','B',1], ['JIF','==',6], ['OUT',3,5], ['OUT',4,5]],
      notes:[
        'REPAIR → 04: after decay, line 04 is restored to full pips and its printed form.',
        'A = your last move.',
        'B = 1 (Strike).',
        'You Struck: jump to 06.',
        'Otherwise: Feint ×5.',
        'Counter ×5.']},
    shield:false,
    unlock:{ops:['REP'], moves:[], vars:[], power:12},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'MENDER carries a card I have been waiting to show you. Line 01: <code>REPAIR → 04</code>. While that card holds, whatever decay does to its IF is undone before the next round.',
      'Underneath, it is SECOND GUESS with a repair kit: you Strike, it Counters; anything else, it Feints. Your ROT flip-flop alternates the wrong way round.',
      'Its OUT lines still rot. So do yours. Pick the one line your program cannot live without and keep it honest.'
    ],
    lesson:{title:'REPAIR', body:[
      '<code>REPAIR → 04</code> restores line 04 to full integrity and to its original printed form, undoing any mutation. It runs as a line like any other, thinking cost included.',
      'Repairs land after decay, and decay takes at most one pip per card per round, so a line repaired every round never crumbles. Dust cannot be repaired.',
      'REPAIR points at a line number. If a card above crumbles and the lines shift, it repairs whatever now sits on that line. REPAIR itself has the longest half-life: 10.'],
      example:[['REP',2], ['JIF','==',5]]},
    watch:'Watch its line 04 snap back to full pips every time decay touches it.',
    hints:[
      'After your Strike it Counters, so Feint next. After anything else it Feints, so Strike next.',
      'Alternate Strike and Feint with a flip-flop. Then ask which card you can least afford to lose. If the Feint crumbles, every line below moves up one and your stack Strikes every round, straight into its Counter.',
      '<code>REPAIR → 04</code>, <code>IF A == B → 05</code>, <code>SET A ← 0</code>, <code>OUT Feint ×5</code>, <code>SET A ← 1</code>, <code>OUT Strike ×5</code>. Line 04 is the Feint.'],
    goals:[{kind:'win'}, {kind:'crumble', max:0, text:'Lose no cards to decay'}, {kind:'hurt', max:20, text:'Take 20 damage or less'}],
    solution:[['REP',4], ['JIF','==',5], ['SET','A',0], ['OUT',3,5], ['SET','A',1], ['OUT',1,5]],
    fails:[
      {cards:[['JIF','==',4], ['SET','A',0], ['OUT',4,5], ['SET','A',1], ['OUT',3,5]], why:'ROT’s flip-flop: your Feints meet its Feints and your Counters meet its Feints too.'},
      {cards:[['OUT',4,5]], why:'Counter every round: it Feints every round.'},
      {cards:[['OUT',2,5]], why:'Guard every round: it Feints every round, and Guard does nothing to a Feint.'}],
    debrief:'REPAIR is the only card in the archive that fights entropy. It costs a line. Spend it on the line that matters.'
  },
  {
    id:'c16', act:'V', title:'Tungsten',
    teaches:{label:'MY_LIFE · FOE_LIFE', icon:'heart'},
    enemy:{name:'TUNGSTEN', avatar:'champ1', title:'The first program',
      desc:'Eight lines, sealed in Cell 74 for thirty-one years. It ignores your moves and reads the score; when it falls behind, it runs a REPAIR before it swings.',
      cards:[['LOAD','A','MY_LIFE'], ['LOAD','B','FOE_LIFE'], ['JIF','<',6], ['JIF','==',8], ['OUT',1,5], ['REP',3], ['OUT',1,5], ['OUT',4,5]],
      notes:[
        'A = its life.',
        'B = your life.',
        'It is behind: jump to 06.',
        'Level: jump to 08.',
        'It is ahead: Strike ×5.',
        'Behind: REPAIR → 03 first, mending the test that sent it here…',
        '…then Strike ×5.',
        'Level: Counter ×5, and wait.']},
    shield:false,
    unlock:{ops:[], moves:[], vars:['MY_LIFE','FOE_LIFE'], power:12},
    start:null, maxCards:14, roundLimit:null,
    brief:[
      'Cell 74. I filed this one myself, thirty-one years ago. It was my first program. I called it TUNGSTEN because nothing I threw at it ever melted it. I have never beaten it.',
      'It does not read your moves. It reads one thing: who is winning. Level, it waits behind a Counter. Ahead or behind, it Strikes. And when it is behind, it runs a REPAIR on its own judgement before it swings.',
      'Every program I sent in tried to out-hit it. Read the score instead. The cell is hot, so keep your own lines alive. Last two facts in the drawer: <code>MY_LIFE</code> and <code>FOE_LIFE</code>.'
    ],
    lesson:{title:'MY_LIFE · FOE_LIFE', body:[
      'Two more facts for LOAD: <b>MY_LIFE</b> is your life, <b>FOE_LIFE</b> the other side’s.',
      'After <code>LOAD A ← MY_LIFE</code> and <code>LOAD B ← FOE_LIFE</code>, <code>IF A > B</code> asks “am I ahead?” and <code>IF A == B</code> asks “is it level?”',
      'Thinking cost is taken from your life before the moves land, so a program that thinks too hard can tip a level score all by itself.'],
      example:[['LOAD','A','MY_LIFE'], ['LOAD','B','FOE_LIFE'], ['JIF','==',5]]},
    watch:'Watch the score, not its moves: level means Counter, anything else means Strike.',
    hints:[
      'While the score is level it Counters. A Feint slips past for 5 and puts you ahead.',
      'While anyone leads, it Strikes. Counter every one of those Strikes for 10, and make sure that Counter card cannot rot.',
      '<code>REPAIR → 05</code>, <code>LOAD A ← MY_LIFE</code>, <code>LOAD B ← FOE_LIFE</code>, <code>IF A == B → 06</code>, <code>OUT Counter ×5</code>, <code>OUT Feint ×5</code>. Line 05 is the Counter.'],
    goals:[{kind:'win'}, {kind:'hurt', max:10, text:'Take 10 damage or less'}, {kind:'rounds', max:12, text:'Win by round 12'}],
    solution:[['REP',5], ['LOAD','A','MY_LIFE'], ['LOAD','B','FOE_LIFE'], ['JIF','==',6], ['OUT',4,5], ['OUT',3,5]],
    fails:[
      {cards:[['REP',4], ['JIF','==',5], ['SET','A',0], ['OUT',3,5], ['SET','A',1], ['OUT',1,5]], why:'MENDER’s flip-flop Strikes on a level score, straight into its Counter, and never reads who is ahead.'},
      {cards:[['OUT',1,5]], why:'Strike every round: the first lands on its Counter, then it leads and trades Strikes with you from 10 ahead.'},
      {cards:[['OUT',5,5]], why:'Focus every round: nothing lands either way while the score stays level, and the moment decay tips it, it Strikes you at +50%. Mostly a draw.'}],
    debrief:'Cell 74 is quiet. TUNGSTEN is still in there, still repairing itself, still reading the score. Thirty-one years, and you read it back. The night shift is yours, Archivist.'
  },
  ];

  return {
    title:'Night Shift at UNIT//74',
    tagline:'Sixteen sealed cells, one new card, move or rule in each. Learn every piece of the game from the programs inside them, then outlast them.',
    prologue:[
      'Night log, UNIT//74. Sixteen cells under the archive, each with a program still running in it. Somebody has to file them before the lead in the walls gives out.',
      'Every cell teaches you one thing. Read what is in there, write something better, and watch what your cards actually do. I will explain each round as it happens.',
    ],
    epilogue:[
      'Final log, UNIT//74. All sixteen cells are filed. You learned every card in the drawer one at a time, and then you used all of them at once.',
      'Go back for any stars you missed, or take what you know to the arena. The night shift is yours. — GRAY',
    ],
    mentor, acts, chapters,
  };
})();

/* Lets Node (ai/story-check.js) load the campaign. Browsers ignore it. */
if(typeof module !== 'undefined' && module.exports) module.exports = {STORY};
