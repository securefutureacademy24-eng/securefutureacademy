export type SimSubscription={subscriptionId:number;slotIndex:number;isDefault:boolean};
export type QueueStatus={lastCheck:number;lastError:string|null;batteryUnrestricted:boolean};
declare const SfaSms:{send(to:string,message:string):Promise<void>;getToken():Promise<string|null>;setToken(token:string):Promise<void>;deleteToken():Promise<void>;startQueue():Promise<void>;stopQueue():Promise<void>;isQueueEnabled():Promise<boolean>;getQueueStatus():Promise<QueueStatus>;requestBackgroundExemption():Promise<void>;openAppSettings():Promise<void>;getSimSubscriptions():Promise<SimSubscription[]>;getSelectedSim():Promise<number>;selectSim(subscriptionId:number):Promise<void>};
export default SfaSms;
