import {
  createWalletClient,
  createPublicClient,
  custom,
  http,
  defineChain,
  parseUnits,
  getAddress,
} from "viem";

export const fuji = defineChain({
  id: 43113,
  name: "Avalanche Fuji",
  nativeCurrency: { name: "AVAX", symbol: "AVAX", decimals: 18 },
  rpcUrls: { default: { http: ["https://api.avax-test.network/ext/bc/C/rpc"] } },
  blockExplorers: { default: { name: "SnowTrace", url: "https://testnet.snowtrace.io" } },
});

const USDC = import.meta.env.NEXT_PUBLIC_USDC_ADDRESS as `0x${string}`;
const TREASURY = import.meta.env.NEXT_PUBLIC_TREASURY_ADDRESS as `0x${string}`;

const ERC20_ABI = [
  {
    type: "function",
    name: "transfer",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "faucet",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
] as const;

// EIP-6963 multi-wallet discovery: modern wallets (MetaMask, Core, Rabby, etc.) announce
// themselves instead of fighting over the single legacy `window.ethereum` slot, which
// can be overwritten or conflict when multiple wallets are installed.
type EIP6963 = { info: { uuid: string; name: string; rdns: string }; provider: any };
const discovered: EIP6963[] = [];

if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (e: any) => {
    const d = e.detail as EIP6963;
    if (d?.info?.uuid && !discovered.some((p) => p.info.uuid === d.info.uuid)) {
      discovered.push(d);
    }
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

function pickProvider() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("eip6963:requestProvider")); // catch late wallet announcements
  }
  if (discovered.length > 0) {
    const mm =
      discovered.find((p) => p.info.rdns === "io.metamask") ||
      discovered.find((p) => /metamask/i.test(p.info.name));
    return (mm || discovered[0]).provider;
  }
  // Legacy fallback: single wallet or multi-provider array
  const w = (globalThis as any).ethereum;
  if (w?.providers?.length) {
    return w.providers.find((p: any) => p.isMetaMask) || w.providers[0];
  }
  return w;
}

function eth() {
  const e = pickProvider();
  if (!e) throw new Error("No wallet found. Install MetaMask or Core.");
  return e;
}

export async function connectWallet(): Promise<string> {
  const provider = eth();
  const accounts: string[] = await provider.request({ method: "eth_requestAccounts" });
  // Make sure we're on Fuji.
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0xa869" }], // 43113
    });
  } catch (e: any) {
    if (e.code === 4902) {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: "0xa869",
            chainName: "Avalanche Fuji C-Chain",
            nativeCurrency: { name: "AVAX", symbol: "AVAX", decimals: 18 },
            rpcUrls: ["https://api.avax-test.network/ext/bc/C/rpc"],
            blockExplorerUrls: ["https://testnet.snowtrace.io"],
          },
        ],
      });
    }
  }
  return getAddress(accounts[0]);
}

function clients(account: string) {
  const wallet = createWalletClient({
    account: getAddress(account),
    chain: fuji,
    transport: custom(eth()),
  });
  const pub = createPublicClient({ chain: fuji, transport: http() });
  return { wallet, pub };
}

/** Get USDC balance of the connected wallet. */
export async function getUsdcBalance(account: string): Promise<number> {
  if (account.startsWith("0xMock")) {
    return 1000.0;
  }
  if (!USDC || USDC === "0x0000000000000000000000000000000000000000") {
    return 0.0;
  }
  const { pub } = clients(account);
  try {
    const balance = await pub.readContract({
      address: USDC,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: [getAddress(account)],
    });
    return Number(balance) / 10 ** 6;
  } catch (e) {
    console.error("Failed to read USDC balance on-chain:", e);
    return 0.0;
  }
}

/** Mint test USDC to the connected wallet. */
export async function faucet(account: string): Promise<string> {
  if (account.startsWith("0xMock")) {
    return `0xmock_faucet_${Date.now()}`;
  }
  const { wallet, pub } = clients(account);
  const hash = await wallet.writeContract({ address: USDC, abi: ERC20_ABI, functionName: "faucet" });
  await pub.waitForTransactionReceipt({ hash });
  return hash;
}

/** Transfer `usdcAmount` USDC to the treasury; returns the tx hash once mined. */
export async function payUsdc(account: string, usdcAmount: number): Promise<string> {
  if (account.startsWith("0xMock")) {
    return `0xmock_pay_${usdcAmount}_${Date.now()}`;
  }
  const { wallet, pub } = clients(account);
  const value = parseUnits(String(usdcAmount), 6);
  const hash = await wallet.writeContract({
    address: USDC,
    abi: ERC20_ABI,
    functionName: "transfer",
    args: [TREASURY, value],
  });
  await pub.waitForTransactionReceipt({ hash });
  return hash;
}
