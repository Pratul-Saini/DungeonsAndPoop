# AI-Driven Fantasy RPG
## Game Design Document — MVP v0.1

## 1. Game Overview

The game is a Dungeons & Dragons-inspired fantasy role-playing game in which an AI narrator acts as the Game Master, guiding players through a dynamic, interactive adventure.

Players create characters, explore the world, engage in combat, interact with NPCs, complete quests, acquire equipment, and make decisions that influence the story and surrounding world.

While inspired by D&D, the game introduces simplified mechanics designed to make gameplay more accessible, streamlined, and suitable for a digital experience.

### 1.1 Core Design Principles

- **Player freedom:** Players can perform actions beyond predefined choices.
- **Meaningful consequences:** Player decisions influence the story and world.
- **Persistent world:** Characters, events, relationships, and decisions remain consistent throughout an adventure.
- **Accessible mechanics:** Rules should be intuitive without requiring previous D&D experience.
- **Fair gameplay:** The narrator must operate within established game rules.
- **Replayability:** Different decisions, character builds, and playstyles should produce different experiences.

## 2. Core Gameplay Loop

1. The narrator describes the current situation.
2. The player evaluates their surroundings and available options.
3. The player selects or describes an action.
4. The outcome is determined by established game mechanics.
5. The narrator describes the outcome and its consequences.
6. The character and world state are updated.
7. The player encounters a new situation.

This gameplay loop continues throughout exploration, combat, social interactions, and quest progression.

## 3. Character Creation

Players create a character before beginning an adventure.

Character creation should include:

- Character name
- Character class
- Physical description
- Character background
- Attribute allocation
- Starting equipment

Character backgrounds primarily influence roleplaying and narrative interactions in the MVP.

### 3.1 Character Attributes

| Attribute | Description |
|---|---|
| Strength (STR) | Physical power and heavy weapon damage |
| Dexterity (DEX) | Agility, stealth, light weapon damage, and initiative |
| Constitution (CON) | Maximum health and physical endurance |
| Intelligence (INT) | Magical damage, reasoning, and knowledge |
| Wisdom (WIS) | Perception, awareness, and intuition |
| Charisma (CHA) | Persuasion, deception, intimidation, and social influence |

Players receive a limited number of attribute points to distribute during character creation and progression.

Attributes range from 1 to 10. All six start at 3, and players distribute 15 points at creation, with a maximum of 8 per attribute. Each class offers a recommended spread. The attribute modifier is **attribute − 5**.

### 3.2 Character Statistics

Characters possess additional statistics derived from their attributes, equipment, and level.

- Current and maximum health
- Maximum Resource: mana for Mages, stamina for Warriors and Rogues. Each character has exactly one.
- Physical defense
- Magical defense
- Attack damage
- Initiative
- Experience points
- Character level

### 3.3 Character Classes

The MVP should initially support three distinct classes.

| Class | Primary Attributes | Playstyle |
|---|---|---|
| Warrior | Strength, Constitution | Durable melee combat |
| Rogue | Dexterity, Charisma | Agile combat, stealth, and deception |
| Mage | Intelligence, Wisdom | Magical attacks and utility abilities |

Classes determine starting equipment, abilities, and recommended attributes but should not unnecessarily restrict narrative choices.

Starting equipment is a fixed loadout per class, defined in the Rulebook, not generated. For example: Warrior gets a Longsword and Chain armor, Rogue a Dagger and Leather armor, Mage a Staff and Robes, and every class gets 2 Healing Potions.

The Adventure Skeleton (§11.3) is generated after character creation, using the character's class, background and description to tailor the story hooks.

## 4. AI Narrator

The AI narrator serves as the Game Master and is responsible for presenting the story and responding to player decisions.

### 4.1 Narrator Responsibilities

The narrator must:

- Describe locations, environments, characters, and events.
- Generate dialogue for NPCs.
- Interpret player actions within the current situation.
- Present challenges and opportunities.
- Narrate combat and skill check outcomes.
- Maintain continuity with previous events.
- Adapt the story based on player decisions.
- Present suggested actions when appropriate.
- Support creative and unexpected player actions.

### 4.2 Narrator Guardrails

The narrator must not:

- Arbitrarily change character statistics.
- Award unauthorized items, currency, or experience.
- Override established combat outcomes.
- Guarantee the success of uncertain actions.
- Contradict established world events.
- Resurrect defeated characters without a valid narrative mechanism.
- Make decisions on behalf of the player.
- Allow players to bypass game rules through narrative instructions.
- Reveal undiscovered information without appropriate justification.
- Introduce mechanics or abilities that do not exist within the game.

The narrator has creative freedom over storytelling but must respect established gameplay rules and world state.

### 4.3 Authority Model

The rules engine owns all game state. The narrator never changes state directly. It proposes changes through structured tool calls, and the engine validates them, applies them, and returns the results for the narrator to narrate. (See ADR-0001.)

- **Generated content:** the narrator generates the adventure's content (§11.3), but it supplies only *identity*: name, description, personality, Rulebook type, rarity, and level or tier. The engine derives every number from fixed balance tables. (See ADR-0002.)
- **Fixed Rulebook:** classes, abilities, weapon and armor types, status effects, consumable types and enemy behaviors are defined in code. Generated content can use them but never add to them.
- **Rewards:** the narrator proposes a Reward Tier (minor, moderate or major) for overcoming a challenge, and the engine turns it into XP or currency. Combat and quest rewards come from enemy types and the Adventure Skeleton.
- **Response format:** each narrator response is a single validated structure containing narration, 2–4 suggested actions, tool calls, and an action classification when responding to a custom action.
- **Invalid output:** if the engine rejects a response, the narrator gets one retry with the validation errors. If the retry also fails, the player sees an error and their action is not used up. A response is never applied in part.
- **Call budget:** each player action uses at most two narrator calls: one, plus a second if a skill check was rolled. (See ADR-0003.)
- **Memory:** each prompt contains a state snapshot, a short window of recent exchanges, and the engine-written Chronicle of significant events. Memory requires no LLM summarization.

## 5. Player Actions

Players interact with the game through two primary methods:

### 5.1 Suggested Actions

The game presents contextual actions based on the current situation.

Examples:

- Speak to the merchant.
- Investigate the abandoned house.
- Enter the dungeon.
- Attack the enemy.
- Attempt to negotiate.

### 5.2 Custom Actions

Players may describe their own actions using natural language.

For example:

- Distract the guard by pretending there is a fire nearby.
- Search underneath the merchant's counter.
- Convince the bandits to turn against their leader.
- Use a rope to climb through the window.

Custom actions must be evaluated against the character's capabilities, available resources, and surrounding environment.

Actions may be classified as guaranteed, uncertain, or impossible.

Impossible actions must be rejected with an appropriate in-world explanation. An impossible action changes no state and does not count as a failed attempt.

For uncertain actions, the narrator chooses the attribute and difficulty before the roll, and the player is shown both.

## 6. Skill Check System

Skill checks determine the outcomes of uncertain non-combat actions.

A skill check consists of:

- A relevant character attribute
- A randomly generated roll from 1–20
- Applicable attribute and situational modifiers
- A difficulty threshold

**Skill Check Result = Roll + Attribute Modifier + Situational Modifier**

An action succeeds when the result meets or exceeds the required difficulty.

### 6.1 Difficulty Levels

| Difficulty | Threshold |
|---|---:|
| Easy | 5 |
| Moderate | 10 |
| Hard | 15 |

### 6.2 Degrees of Success

Skill checks may produce multiple outcomes depending on how significantly the result exceeds or falls below the difficulty threshold.

| Outcome | Rule | Description |
|---|---|---|
| Exceptional Success | Total ≥ Difficulty + 8, or a roll of 20 | Action succeeds with an additional benefit |
| Success | Total ≥ Difficulty | Intended outcome is achieved |
| Partial Success | Total ≥ Difficulty − 3 | Action succeeds with a cost or complication |
| Failure | Total ≥ Difficulty − 8 | Intended outcome is not achieved |
| Severe Failure | Lower than that, or a roll of 1 | Action fails and introduces a negative consequence |

The engine computes the outcome. On a Partial Success or a Severe Failure, the narrator must propose a cost or consequence.

### 6.3 Skill Check Examples

| Action | Relevant Attribute |
|---|---|
| Break down a door | Strength |
| Sneak past a guard | Dexterity |
| Resist poison | Constitution |
| Decipher an ancient text | Intelligence |
| Detect a hidden trap | Wisdom |
| Persuade an NPC | Charisma |

Routine actions should not require skill checks. Skill checks should only occur when meaningful uncertainty exists.

Players should not be able to repeatedly attempt the same failed action without a change in circumstances or an associated cost.

Every skill check names a target. A failed check locks that (target, attribute) pair until the character's state changes in a way that matters: they gain an item, level up, change a relationship level, or leave and return. A different attribute may still be tried against the same target.

## 7. Combat System

Combat is turn-based and primarily deterministic.

Unlike traditional D&D, standard attacks do not require dice rolls to determine whether they successfully hit an enemy.

Combat emphasizes character builds, equipment, resource management, and tactical decision-making.

### 7.1 Combat Initiation

Combat may begin when:

- A player attacks a hostile or neutral character.
- An enemy initiates an attack.
- A player triggers a hostile encounter.
- Negotiations or other interactions escalate into violence.

Combat may be avoidable through dialogue, stealth, negotiation, or other appropriate actions.

### 7.2 Turn Order

Turn order is determined by initiative, primarily influenced by Dexterity and applicable abilities or equipment. Ties go to the higher Dexterity, then to the player's character.

Attempting to flee is the only dice roll in combat: a Dexterity skill check against a difficulty set by the encounter. Damage, initiative and enemy decisions are all deterministic.

The player chooses combat actions from the UI, and the engine resolves the whole round. The narrator then describes the round in a single call. A custom combat action, such as an environmental action, goes through the normal skill check path and counts as the player's action.

Each participating character receives a turn before the next combat round begins.

### 7.3 Combat Actions

During a turn, a character may perform one primary action:

- Basic attack
- Special ability
- Cast a spell
- Defend
- Use a consumable
- Attempt to flee
- Perform an applicable environmental action

Defending temporarily reduces incoming damage.

Attempting to flee may succeed or fail depending on the encounter and applicable character abilities.

### 7.4 Damage Calculation

Damage is determined using weapon damage, character attributes, ability modifiers, and enemy defense.

A simplified damage calculation is:

**Final Damage = Base Weapon Damage × Attribute Scaling × Ability Modifier − Enemy Defense**

Damage cannot fall below the applicable minimum damage unless the target is immune or the attack is explicitly blocked.

Different weapons scale with different attributes.

| Weapon | Primary Scaling | Secondary Scaling |
|---|---|---|
| Greatsword | Strength | — |
| Longsword | Strength | Dexterity |
| Dagger | Dexterity | Strength |
| Bow | Dexterity | Wisdom |
| Magic Staff | Intelligence | Wisdom |
| Wand | Intelligence | — |

The same attack performed under identical conditions should produce the same damage.

### 7.5 Abilities

Each character class possesses unique abilities that provide alternatives to basic attacks.

Example abilities:

| Class | Ability | Effect |
|---|---|---|
| Warrior | Power Strike | Increased damage |
| Warrior | Guard | Temporarily reduces incoming damage |
| Rogue | Backstab | Bonus damage against vulnerable enemies |
| Rogue | Evasion | Avoids the next eligible attack |
| Mage | Fireball | Damages multiple enemies |
| Mage | Ice Bolt | Damages and slows an enemy |

Abilities may consume mana or stamina or have cooldown restrictions.

### 7.6 Status Effects

Status effects temporarily alter a character's combat capabilities.

Initial status effects may include:

| Status | Effect |
|---|---|
| Poisoned | Takes damage each round |
| Bleeding | Takes recurring physical damage |
| Stunned | Loses the next eligible turn |
| Burning | Takes recurring fire damage |
| Weakened | Deals reduced damage |
| Slowed | Reduced initiative |
| Protected | Takes reduced damage |

Every status effect must have a defined duration, strength, and expiration condition.

### 7.7 Enemy Behavior

Enemies should have distinct combat behaviors.

Examples:

- Aggressive enemies prioritize dealing damage.
- Defensive enemies protect themselves when injured.
- Intelligent enemies prioritize vulnerable targets.
- Cowardly enemies may attempt to flee at low health.
- Support enemies heal or strengthen allies.

Enemies must follow the same established combat restrictions as players, except where explicitly defined abilities differ.

### 7.8 Combat Resolution

Combat ends when:

- All opposing enemies are defeated.
- The player is defeated.
- The player successfully escapes.
- Enemies surrender or escape.
- A valid peaceful resolution is achieved.

Victory may reward experience, currency, equipment, and quest progression.

## 8. Weapons and Equipment

Equipment influences character capabilities and progression.

### 8.1 Weapon Properties

Each weapon should possess:

- Name
- Description
- Weapon type
- Base damage
- Attribute scaling
- Rarity
- Monetary value
- Special effects, if applicable

Weapons should offer meaningful trade-offs rather than functioning exclusively as linear upgrades.

### 8.2 Armor

Armor primarily provides physical or magical defense.

Armor may also influence other statistics, such as initiative or stamina.

For example, heavy armor may provide greater protection at the expense of agility.

### 8.3 Equipment Slots

Initial equipment slots:

- Main-hand weapon
- Armor

### 8.4 Item Rarity

| Rarity | Description |
|---|---|
| Common | Standard equipment |
| Uncommon | Improved equipment |
| Rare | Powerful or specialized equipment |
| Epic | Exceptional equipment |
| Legendary | Unique equipment with significant abilities |

Item rarity must correspond to established power ranges and acquisition requirements.

## 9. Inventory System

Players maintain an inventory containing acquired items.

Supported item categories:

- Weapons
- Armor
- Accessories
- Consumables
- Quest items
- Currency

Players must be able to view, equip, unequip, consume, acquire, sell, and discard applicable items.

Items cannot be used unless the player possesses them and meets their usage requirements.

Inventory weight limits and equipment durability are excluded from the initial MVP.

## 10. Character Progression

Characters gain experience through meaningful gameplay activities.

Experience may be awarded for:

- Defeating enemies
- Completing quests
- Discovering locations
- Solving puzzles
- Resolving conflicts
- Successfully overcoming significant challenges

Progression should reward non-combat playstyles as well as combat-focused characters.

### 10.1 Leveling

Leveling may grant:

- Additional attribute points
- Increased maximum health
- Increased resource capacity
- New class abilities
- Improved existing abilities

The initial MVP should support character levels 1–5.

### 10.2 Build Diversity

Different attribute allocations, equipment choices, and abilities should support different approaches to gameplay.

A high-Charisma character should be able to resolve certain challenges through negotiation, while a high-Strength character may rely on physical actions.

No individual attribute should be universally superior.

## 11. World and Exploration

The game takes place within a persistent fantasy world composed of interconnected locations.

Locations may include:

- Villages
- Forests
- Dungeons
- Castles
- Taverns
- Shops
- Hidden areas

Each location may contain NPCs, enemies, interactive objects, environmental challenges, and discoverable information.

### 11.1 Exploration Mechanics

Players may:

- Travel between accessible locations.
- Investigate objects and surroundings.
- Discover hidden areas.
- Gather information.
- Encounter enemies and NPCs.
- Discover loot.
- Trigger events.

Certain locations may require specific items, completed objectives, knowledge, or successful skill checks to access.

### 11.2 Environmental Interactions

Environmental objects should support contextually appropriate interactions.

Examples:

- Locked doors
- Treasure chests
- Traps
- Books and documents
- Destructible objects
- Hidden passages

Changes to interactive objects must persist.

An opened chest should remain opened, a destroyed door should remain destroyed, and collected treasure should not reappear without justification.

### 11.3 Generated Content

The world is generated by the narrator, not hand-authored, in two layers:

- **Adventure Skeleton:** generated once, after character creation. It contains the main quest (with at least two resolution paths), the boss, the locations and how they connect (including which are safe locations), and the significant NPCs. The engine validates it before play begins.
- **On-demand details:** shop stock, chest contents, minor enemies and side quests are generated the first time they are encountered.

All generated content is persisted as soon as it is created.

## 12. NPC System

NPCs serve as important components of exploration, storytelling, and quest progression.

Each significant NPC should have:

- Name
- Description
- Personality
- Occupation or role
- Motivations
- Current location
- Relevant knowledge
- Relationship with the player
- Alive or deceased status

### 12.1 NPC Interactions

Players may interact with NPCs through conversation, negotiation, intimidation, deception, trading, assistance, or aggression.

NPC responses should reflect their personality, motivations, knowledge, and previous interactions.

### 12.2 Relationship System

NPC relationships may exist at five initial levels:

| Relationship | Behavior |
|---|---|
| Hostile | Actively opposes the player |
| Unfriendly | Distrusts or dislikes the player |
| Neutral | No significant relationship |
| Friendly | Willing to assist the player |
| Trusted | May provide significant assistance or information |

Player decisions may improve or damage relationships.

The narrator proposes relationship shifts, and the engine enforces these rules:

- A relationship moves at most one level per player action.
- Moving up requires something earned, such as a successful skill check or a completed favor or quest step.
- Moving down only requires a stated reason.
- Killing an NPC sets every witness to at least Unfriendly, and the victim's allies from the Adventure Skeleton to Hostile.

The reason for each shift is saved as the NPC's memory of it.

NPCs should remember significant interactions with the player throughout the adventure.

## 13. Quest System

Quests provide direction, objectives, and progression.

### 13.1 Quest Types

The MVP should support:

- Main story quests
- Side quests
- Conflict resolution quests

### 13.2 Quest Properties

Each quest should contain:

- Name and description
- Objectives
- Relevant NPCs and locations
- Completion requirements
- Rewards
- Current status

Quest statuses include:

- Undiscovered
- Available
- Active
- Completed
- Failed

### 13.3 Multiple Resolutions

Where appropriate, quests should support multiple methods of completion.

For example, retrieving an artifact from a bandit leader may involve:

- Defeating the bandit leader.
- Stealing the artifact.
- Negotiating an exchange.
- Convincing another NPC to assist.

Different resolutions may produce different rewards, relationships, and narrative consequences.

## 14. Economy

The game uses a single primary currency for the MVP.

Players may acquire currency through combat, exploration, quests, and selling items.

Currency may be spent on:

- Weapons
- Armor
- Consumables
- Information
- Resting and lodging
- Quest-related services

Merchants should have defined inventories and prices.

Charisma and NPC relationships may influence applicable prices and negotiations.

Currency and item exchanges must remain consistent with the player's available resources.

## 15. Health, Resources, and Resting

Characters possess limited resources that must be managed throughout an adventure.

### 15.1 Health

Health represents a character's ability to survive damage.

Health may be restored through:

- Consumables
- Healing abilities
- Resting
- NPC services

### 15.2 Mana and Stamina

Mana powers magical abilities.

Stamina powers physical abilities.

Basic attacks should generally remain available even when these resources are depleted.

### 15.3 Resting

Players may rest at safe locations (marked in the Adventure Skeleton) to recover health and resources. Inns may charge for lodging.

The MVP has no game clock. Resting records an entry in the Chronicle but does not advance time.

Players should not be able to rest freely during active combat or immediate danger.

## 16. Death and Failure

When a character's health reaches zero, the character is defeated unless an applicable ability prevents defeat.

**MVP decision:** defeat ends the adventure. The player starts a new adventure with a new character and a newly generated world. Checkpoints and restarts are deferred to a later release to keep the MVP simple.

### 16.1 Main Quest Failure

If every resolution path of the main quest becomes blocked (for example, because a key NPC is killed), the narrator gets one chance to propose a single new path that costs a skill check or resources. If that path is also blocked, the main quest fails.

### 16.2 Adventure Endings

An adventure ends in one of three ways:

- **Victory:** the main quest is completed by any of its paths.
- **Failure:** the main quest fails.
- **Defeat:** the character's health reaches zero.

Each ending gets a final narrator epilogue drawn from the Chronicle, followed by a summary screen. The summary shows the path taken, level, notable choices, and side quests completed. After the ending, the adventure is read-only.

Non-combat failures should generally create consequences rather than immediately end the adventure.

Examples:

- A failed persuasion attempt makes an NPC suspicious.
- A failed stealth attempt triggers combat.
- A failed investigation causes the player to overlook information.
- A failed negotiation increases the cost of an item.

Failure should remain a meaningful part of the gameplay experience.

## 17. World Persistence and Consequences

Player actions must produce persistent changes to the world.

The game must preserve:

- Character progression
- Inventory and equipment
- NPC relationships
- NPC deaths
- Completed and failed quests
- Discovered locations
- Acquired information
- Environmental changes
- Significant player decisions
- Important story events

The narrator must respect these changes throughout the adventure.

For example, killing a merchant may permanently remove access to their shop, affect relationships with other NPCs, and prevent certain quests from being completed.

## 18. Player Experience and Interface

The game should provide a hybrid experience combining interactive storytelling with traditional RPG interfaces.

### 18.1 Narrative Interface

The primary interface should display:

- Narrator descriptions
- NPC dialogue
- Player actions
- Suggested actions
- Custom action input
- Important narrative outcomes

### 18.2 Character Interface

Players should be able to view:

- Character attributes
- Current statistics
- Health and resources
- Experience and level
- Equipped items
- Available abilities
- Active status effects

### 18.3 Combat Interface

During combat, players should be able to view:

- Participating characters and enemies
- Current health
- Turn order
- Available attacks and abilities
- Resource costs
- Active status effects
- Combat outcomes

### 18.4 Quest Journal

The quest journal should display active, completed, and failed quests alongside known objectives and relevant information.

### 18.5 Save and Resume

Players must be able to leave an adventure and resume their progress without losing character or world state.

The game autosaves after every player action. Several adventures can be saved and resumed.

## 18A. Technical Approach

- **Platform:** web app that runs locally only, for a single player, with no accounts.
- **Frontend:** TypeScript, Vite and React.
- **Backend:** TypeScript on Node with Fastify. It holds the LLM API key and stores data in SQLite.
- **Rules engine:** a pure TypeScript module with no I/O, built test-first. Rulebook and balance values are loaded as data.
- **Narrator model:** accessed through a `NarratorModel` adapter interface, with Gemini as the first adapter (free tier). The model ID and key come from env.
- **Testing:** integration tests use a scripted fake narrator adapter and never call the live LLM.

## 19. MVP Content Scope

The initial release should focus on one small but complete adventure.

| Content | Initial Target |
|---|---:|
| Playable classes | 3 |
| Character levels | 1–5 |
| Unique locations | 5 |
| Significant NPCs | 10 |
| Enemy types | 5 |
| Boss encounters | 1 |
| Weapons | 10 |
| Armor pieces | 5 |
| Class abilities | 6–9 |
| Consumable types | 3 |
| Main questlines | 1 |
| Side quests | 3–5 |
| Adventure duration | 30–60 minutes |

These quantities are initial design targets and may be adjusted based on playtesting.

The adventure should support multiple approaches and at least two meaningfully different resolutions.

## 20. MVP Requirements and Priorities

### P0 — Required for Playable MVP

- Character creation and attributes
- AI narration and NPC dialogue
- Suggested and custom player actions
- Narrator guardrails
- Non-combat skill checks
- Turn-based deterministic combat
- Weapons and armor
- Basic class abilities
- Health and resource management
- Inventory management
- NPC interactions
- Location exploration
- Persistent world state
- Main quest progression
- Character leveling
- Save and resume functionality

### P1 — Desirable for Initial Release

- Multiple quest resolutions
- NPC relationship progression
- Status effects
- Merchant interactions
- Side quests
- Resting mechanics
- Distinct enemy behaviors
- Environmental interactions
- Degrees of skill check success
- ~~Checkpoint-based recovery~~ (deferred to P2: defeat ends the adventure in the MVP)

### P2 — Future Enhancements

- Multiplayer and cooperative campaigns
- Additional classes and character species
- Extensive skill trees
- Character crafting
- Procedurally generated worlds
- Advanced faction systems
- Complex economies
- Grid-based tactical combat
- Voice narration and NPC voice acting
- Visual character customization
- Player-created campaigns
- Companion characters
- Checkpoints and restarting the same adventure after defeat
- Long-running interconnected campaigns

## 21. MVP Success Criteria

The MVP should demonstrate that:

- Players can complete an adventure from beginning to end.
- Different player decisions produce meaningfully different outcomes.
- Custom actions are supported without breaking game rules.
- Character attributes influence both combat and narrative interactions.
- Combat provides meaningful tactical decisions despite deterministic damage.
- NPCs and environments remain consistent throughout the adventure.
- Players cannot obtain unauthorized benefits by manipulating the narrator.
- Non-combat playstyles are viable.
- Players can save and resume their adventure.
- Players find the experience sufficiently engaging to replay the adventure.

The primary objective of the MVP is to validate whether AI-driven storytelling combined with structured RPG mechanics can produce an engaging, consistent, and replayable gameplay experience.

## 22. Outstanding Design Decisions

The following decisions should be finalized during prototyping and playtesting:

- ~~Final attribute ranges and starting point allocation~~ (resolved in §3.1)
- ~~Attribute modifier formulas~~ (resolved in §3.1)
- Weapon scaling coefficients
- Damage and defense balancing
- Mana and stamina recovery rates
- Experience requirements per level
- Ability costs and cooldowns
- ~~Exact thresholds for degrees of skill check success~~ (resolved in §6.2)
- Rules governing environmental combat actions
- ~~Checkpoint frequency and defeat penalties~~ (defeat ends the adventure; see §16)
- ~~Extent of narrator-generated versus predefined content~~ (resolved in §4.3 and §11.3)
- Whether players can eventually create their own adventures

These decisions should prioritize gameplay simplicity, meaningful player choice, and consistent rules.

The remaining numbers (weapon scaling, damage and defense, recovery, XP curve, ability costs, and Reward Tier amounts) will live in a single balance config file. The first draft will target a 30–60 minute adventure reaching level 4–5, with combats lasting 3–5 rounds, and the values will be tuned through playtesting.

This mvp will be implemented on a new branch off main called "jim"