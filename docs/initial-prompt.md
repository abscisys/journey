# Initial Prompt Log

**Date:** Sat Dec 12 2026  
**Working directory:** D:\dev\journey  
**GitHub repo:** git@github.com:abscisys/journey.git  

## Summary of Request

Implement an "open word generator" — a 3D journey generator webpage where the camera moves forward/left/right as if the user is a pedestrian or car driver through a landscape that varies in rendering fidelity by distance:

- Far forward: dots
- Far middle: 3D mesh
- Near middle: grayed 3D image
- Immediate/near: fully colourised 3D rendering

**Journey modes:**
1. Fictitious landscape with terrain selection (earth city, field, campagne, mars, moon, saturn)
2. GPS-driven journey between 2 GPS coordinates, as realistic as possible (satellite images, street pictures, 3D models, maps)

**User options:**
- Render directly on webpage OR download video of result
- Movement speed (fixed or adaptive to situation, e.g. walking up a hill)

**Harness requirements (specialized agents):**
- Movie realisation, light management, 3D mapping, 3D rendering, execution performance, DSP, architecture, security (post-quantum)

**Architecture:**
- High-level architecture: client vs server processing split, parallelization strategy, technology selection (Rust/Go/other server; WebGPURenderer/WebGLRenderer/other client)

**Project management:**
- Project manager agent with detailed action plan favouring parallelism: first MVP, then milestones adding value toward the final rendition

**Repository & workflow:**
- Commit code to git@github.com:abscisys/journey.git with appropriate .gitignore
- Each feature on its own branch
- Code reviewed by 4 agent types BEFORE commit/push: solution architect, cyber security expert, performance engineer, technology experts
- Performance engineer + technology experts work hand-in-hand (expert fixes problems spotted by performance engineer)
- Performance profiling via custom lib that costs 0 once compiled in release mode

**Autonomy:**
- Harness must be autonomous — no prompting to execute, commit, or push
- Only allowed to raise questions to user:
  1. Technology selection at the very beginning
  2. If collective decision agents cannot agree on one decision with >85% individual agent validation
- When asking questions: context, max 5 propositions with reasoning, recommendation with justification + drawback, user decides (add note or propose alternative)
