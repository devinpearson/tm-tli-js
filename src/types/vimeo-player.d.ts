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
      },
    );
    on(event: string, callback: (data: { seconds: number }) => void | Promise<void>): void;
    ready(): Promise<void>;
    setCurrentTime(seconds: number): Promise<number>;
    getCurrentTime(): Promise<number>;
    destroy(): Promise<void>;
  }
}
