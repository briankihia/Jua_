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

function eth() {
  const e = (globalThis as any).ethereum;
  if (!e) throw new Error("No wallet found. Install MetaMask or Core.");
  return e;
}

export async function connectWallet(): Promise<string> {
  const accounts: string[] = await eth().request({ method: "eth_requestAccounts" });
  // Make sure we're on Fuji.
  try {
    await eth().request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0xa869" }], // 43113
    });
  } catch (e: any) {
    if (e.code === 4902) {
      await eth().request({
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
