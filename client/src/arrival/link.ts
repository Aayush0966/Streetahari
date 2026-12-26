import { PROTOCOL, type FromApogee, type FromCity, type Signal } from './protocol';

export interface Guest {
  gentle(on: boolean): void;
  follow(message: Extract<FromApogee, { apogee: 'clock' }>): void;
  leave(): void;
  park(): void;
}

/** The city's end of the line to the page it is shown in. */
export class Link {
  private readonly said = new Set<Signal>();
  private readonly stop = new AbortController();

  constructor(
    private readonly origin: string,
    guest: Guest,
  ) {
    window.addEventListener(
      'message',
      (event: MessageEvent<FromApogee | string>) => {
        if (event.source !== window.parent || event.origin !== origin) return;
        const m = event.data;
        if (typeof m !== 'object' || m === null) return;
        if (m.apogee === 'hello') this.greet();
        else if (m.apogee === 'gentle') guest.gentle(m.on);
        else if (m.apogee === 'clock') guest.follow(m);
        else if (m.apogee === 'leave') guest.leave();
        else if (m.apogee === 'park') {
          guest.park();
          this.say({ city: 'parked' });
        }
      },
      { signal: this.stop.signal },
    );
    this.greet();
  }

  /** Whoever starts to listen late hears everything that has been said. */
  private greet() {
    this.say({ city: 'hello', protocol: PROTOCOL });
    for (const name of this.said) this.say({ city: 'signal', name });
  }

  say(message: FromCity) {
    window.parent.postMessage(message, this.origin);
  }

  signal(name: Signal) {
    performance.mark(`itahari:${name}`);
    if (this.said.has(name)) return;
    this.said.add(name);
    this.say({ city: 'signal', name });
  }

  close() {
    this.stop.abort();
  }
}
