import { Sfx } from '../audio/sfx.ts'
import { Voice } from '../audio/voice.ts'
import { Lobby } from '../ui/lobby.ts'
import { Meeting, type Answer } from '../ui/meeting.ts'
import { Results } from '../ui/results.ts'
import { Topics } from '../ui/topics.ts'
import { Training, type Group } from '../ui/training.ts'
import { Engine } from './engine.ts'

interface Screen {
  el: HTMLElement
  destroy(): void
}

/**
 * Переключает экраны: вход с проверкой камеры → темы → обучение по теме.
 * После темы «Знакомство» встреча с Айгерим и итоги, после остальных снова темы.
 */
export class App {
  private engine = new Engine()
  private voice = new Voice()
  private sfx = new Sfx()
  private screen: Screen | null = null
  private readonly root: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
  }

  start() {
    this.show(() => new Lobby(this.engine, this.voice, this.sfx, () => this.topics()))
  }

  private topics() {
    this.show(() => new Topics((g) => this.training(g)))
  }

  private training(group: Group) {
    this.show(() => new Training(this.engine, this.voice, this.sfx, group, () => (group.id === 'meet' ? this.meeting() : this.topics())))
  }

  private meeting() {
    this.show(() => new Meeting(this.engine, this.voice, this.sfx, (answers, ms) => this.results(answers, ms)))
  }

  private results(answers: Answer[], ms: number) {
    this.show(() => new Results(this.engine, answers, ms, () => this.meeting(), () => this.topics()))
  }

  /**
   * Старый экран закрываем до того, как создать новый: экран сразу начинает говорить,
   * а destroy() старого останавливает голос и оборвал бы первую реплику нового.
   */
  private show(make: () => Screen) {
    this.screen?.destroy()
    this.screen = null
    const next = make()
    this.screen = next
    this.root.replaceChildren(next.el)
    window.scrollTo(0, 0)
  }
}
