declare module "@vimeo/player" {
  export default class Player {
    constructor(
      element: HTMLElement | string,
      options?: {
        id?: number;
        url?: string;
        responsive?: boolean;
        title?: boolean;
        byline?: boolean;
        portrait?: boolean;
        /** False hides the speed control. */
        speed?: boolean;
      },
    );
    on(
      event: string,
      callback: (data: { seconds: number; playbackRate?: number }) => void | Promise<void>,
    ): void;
    ready(): Promise<void>;
    setCurrentTime(seconds: number): Promise<number>;
    getCurrentTime(): Promise<number>;
    setPlaybackRate(playbackRate: number): Promise<number>;
    destroy(): Promise<void>;
  }
}
