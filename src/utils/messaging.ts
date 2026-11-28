import { defineExtensionMessaging } from '@webext-core/messaging';

export interface ProtocolMap {
    fetch(data: RequestInit & { url: string }): any;
    webmsxyw(data: { path: string, body: any }): { 'X-s': string; 'X-t': string; };
    mnsv2(args: any): string;
    openPopup(): void;
    openTaskDialog(data: { name: string } & Record<string, any>): void;
    /** 返回 true 表示已成功交给浏览器或写入自定义目录 */
    download(options: TaskDownloadOption): Promise<boolean>;
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();